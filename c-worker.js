const MAX_OUTPUT_BYTES = 32768;

class WasiExit extends Error {
  constructor(code) {
    super(`Program exited with code ${code}`);
    this.code = code;
  }
}

class OutputLimitError extends Error {
  constructor() {
    super('程序输出超过 32KB 上限，已强制截断并中止');
  }
}

let clangModulePromise = null;
async function loadClang() {
  if (!clangModulePromise) {
    clangModulePromise = import('./vendor/clang/bundle.js').catch((err) => {
      clangModulePromise = null;
      const hint =
        self.location.protocol === 'file:'
          ? '检测到使用 file:// 直接打开网页，浏览器安全策略会阻止加载本地 WASM/Worker。请改用静态托管或任意 HTTP 服务器访问。'
          : '静态编译资源（./vendor/clang/bundle.js 或 .wasm/.tar）未能成功加载（可能托管平台限制大文件未上传，或网络中断）。';
      const detail = err && err.message ? err.message : String(err);
      const wrapped = new Error(`${hint}\n[不影响主线] 可先跳过网页 C 编译，直接用本地编译器配合自检完成阶段 1。\n（原始细节：${detail}）`);
      wrapped.isAssetLoadError = true;
      throw wrapped;
    });
  }
  return clangModulePromise;
}

function createSandboxedWasi() {
  let memory = null;
  let stdoutBytes = 0;
  let stderrBytes = 0;
  let truncated = false;
  const stdoutChunks = [];
  const stderrChunks = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const encoder = new TextEncoder();

  function view() {
    return new DataView(memory.buffer);
  }

  const imports = {
    wasi_snapshot_preview1: {
      proc_exit(code) {
        throw new WasiExit(code >>> 0);
      },
      args_sizes_get(argcPtr, argvBufSizePtr) {
        const dv = view();
        dv.setUint32(argcPtr, 1, true);
        dv.setUint32(argvBufSizePtr, 7, true);
        return 0;
      },
      args_get(argvPtr, argvBufPtr) {
        const dv = view();
        const bytes = new Uint8Array(memory.buffer);
        bytes.set(encoder.encode('main.c\0'), argvBufPtr);
        dv.setUint32(argvPtr, argvBufPtr, true);
        return 0;
      },
      environ_sizes_get(countPtr, bufSizePtr) {
        const dv = view();
        dv.setUint32(countPtr, 0, true);
        dv.setUint32(bufSizePtr, 0, true);
        return 0;
      },
      environ_get() {
        return 0;
      },
      fd_fdstat_get(fd, statPtr) {
        if (fd !== 0 && fd !== 1 && fd !== 2) return 8;
        const dv = view();
        dv.setUint8(statPtr, 2);
        dv.setUint16(statPtr + 2, 0, true);
        dv.setBigUint64(statPtr + 8, 0n, true);
        dv.setBigUint64(statPtr + 16, 0n, true);
        return 0;
      },
      fd_prestat_get() {
        return 8;
      },
      fd_prestat_dir_name() {
        return 8;
      },
      fd_write(fd, iovsPtr, iovsLen, nwrittenPtr) {
        if (fd !== 1 && fd !== 2) return 8;
        const dv = view();
        const mem = new Uint8Array(memory.buffer);
        let written = 0;

        for (let i = 0; i < iovsLen; i++) {
          const bufPtr = dv.getUint32(iovsPtr + i * 8, true);
          const bufLen = dv.getUint32(iovsPtr + i * 8 + 4, true);
          const slice = mem.slice(bufPtr, bufPtr + bufLen);

          if (fd === 1) {
            if (stdoutBytes + slice.byteLength > MAX_OUTPUT_BYTES) {
              const remain = Math.max(0, MAX_OUTPUT_BYTES - stdoutBytes);
              if (remain > 0) stdoutChunks.push(slice.slice(0, remain));
              truncated = true;
              dv.setUint32(nwrittenPtr, written + remain, true);
              throw new OutputLimitError();
            }
            stdoutBytes += slice.byteLength;
            stdoutChunks.push(slice);
          } else {
            if (stderrBytes + slice.byteLength > MAX_OUTPUT_BYTES) {
              const remain = Math.max(0, MAX_OUTPUT_BYTES - stderrBytes);
              if (remain > 0) stderrChunks.push(slice.slice(0, remain));
              truncated = true;
              dv.setUint32(nwrittenPtr, written + remain, true);
              throw new OutputLimitError();
            }
            stderrBytes += slice.byteLength;
            stderrChunks.push(slice);
          }
          written += bufLen;
        }

        dv.setUint32(nwrittenPtr, written, true);
        return 0;
      },
      fd_read() {
        return 52;
      },
      fd_seek() {
        return 70;
      },
      fd_close() {
        return 0;
      },
      clock_time_get(clockId, precision, timePtr) {
        const dv = view();
        const ns = BigInt(Math.round(performance.now() * 1e6));
        dv.setBigUint64(timePtr, ns, true);
        return 0;
      },
      random_get(bufPtr, bufLen) {
        const bytes = new Uint8Array(memory.buffer, bufPtr, bufLen);
        crypto.getRandomValues(bytes);
        return 0;
      }
    }
  };

  return {
    imports,
    bind(instance) {
      memory = instance.exports.memory;
    },
    getOutput() {
      const concat = (chunks, total) => {
        const out = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
          out.set(c, offset);
          offset += c.byteLength;
        }
        return decoder.decode(out);
      };
      return {
        stdout: concat(stdoutChunks, stdoutBytes),
        stderr: concat(stderrChunks, stderrBytes),
        truncated
      };
    }
  };
}

let compilerLoaded = false;

self.onmessage = async (event) => {
  const { runId, code } = event.data || {};
  if (typeof code !== 'string') return;

  const tCompile0 = performance.now();
  const compileErrChunks = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });

  try {
    self.postMessage({
      runId,
      type: 'status',
      phase: 'loading',
      message: compilerLoaded
        ? '正在本地 Clang WASM 编译...'
        : '首次加载本地 Clang WASM 编译器（纯静态资源，无服务端编译）...'
    });

    const { runClang, Exit } = await loadClang();

    const outFiles = await runClang(
      [
        'clang',
        '-std=c11',
        '-Wall',
        '-Wextra',
        '-O1',
        'main.c',
        '-o',
        'main.wasm'
      ],
      { 'main.c': code },
      {
        stderr(bytes) {
          if (bytes) compileErrChunks.push(decoder.decode(bytes, { stream: true }));
        },
        fetchProgress(percent) {
          self.postMessage({ runId, type: 'progress', percent });
        }
      }
    );

    compilerLoaded = true;
    const compileTimeMs = Math.round(performance.now() - tCompile0);
    const compileMessages = compileErrChunks.join('') + decoder.decode();
    const wasmBinary = outFiles['main.wasm'];

    if (!wasmBinary) {
      self.postMessage({
        runId,
        type: 'done',
        ok: false,
        compileSuccess: false,
        exitCode: 1,
        stdout: '',
        stderr: compileMessages || '编译失败：未生成可执行 WebAssembly 产物',
        compileTimeMs,
        runTimeMs: 0,
        truncated: false
      });
      return;
    }

    self.postMessage({
      runId,
      type: 'status',
      phase: 'running',
      message: '编译成功，正在隔离 WASI 沙箱执行（3 秒超时保护）...'
    });

    const wasi = createSandboxedWasi();
    const mod = await WebAssembly.compile(wasmBinary);
    const instance = await WebAssembly.instantiate(mod, wasi.imports);
    wasi.bind(instance);

    const tRun0 = performance.now();
    let exitCode = 0;
    let runtimeNotice = '';

    try {
      if (typeof instance.exports._start === 'function') {
        instance.exports._start();
      } else if (typeof instance.exports.main === 'function') {
        exitCode = instance.exports.main() | 0;
      } else {
        throw new Error('未找到 _start 或 main 入口');
      }
    } catch (runErr) {
      if (runErr instanceof WasiExit) {
        exitCode = runErr.code;
      } else if (runErr instanceof OutputLimitError) {
        exitCode = 124;
        runtimeNotice = `\n[沙箱中止] ${runErr.message}`;
      } else {
        exitCode = 1;
        runtimeNotice = `\n[运行时异常] ${runErr?.message || String(runErr)}`;
      }
    }

    const runTimeMs = Math.round(performance.now() - tRun0);
    const out = wasi.getOutput();
    const fullStderr = [compileMessages.trim(), out.stderr.trim(), runtimeNotice.trim()]
      .filter(Boolean)
      .join('\n');

    self.postMessage({
      runId,
      type: 'done',
      ok: exitCode === 0 && !out.truncated,
      compileSuccess: true,
      exitCode,
      stdout: out.stdout,
      stderr: fullStderr,
      compileTimeMs,
      runTimeMs,
      truncated: out.truncated
    });
  } catch (err) {
    const compileTimeMs = Math.round(performance.now() - tCompile0);
    const msg = compileErrChunks.join('') + decoder.decode();
    let isClangExit = false;
    try {
      const mod = await loadClang();
      isClangExit = err instanceof mod.Exit;
    } catch {
      isClangExit = false;
    }

    if (isClangExit) {
      self.postMessage({
        runId,
        type: 'done',
        ok: false,
        compileSuccess: false,
        exitCode: err.code ?? 1,
        stdout: '',
        stderr: msg || err.message,
        compileTimeMs,
        runTimeMs: 0,
        truncated: false
      });
      return;
    }

    self.postMessage({
      runId,
      type: 'done',
      ok: false,
      assetError: Boolean(err?.isAssetLoadError),
      compileSuccess: false,
      exitCode: 1,
      stdout: '',
      stderr: msg || err?.message || '编译或资源加载失败（不影响主线学习与自检）',
      compileTimeMs,
      runTimeMs: 0,
      truncated: false
    });
  }
};
