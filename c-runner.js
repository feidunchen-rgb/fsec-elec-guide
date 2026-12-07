export const C_PRESETS = [
  {
    id: 'bitmask',
    label: '案例 1：位运算置位与清零',
    code: `#include <stdio.h>
#include <stdint.h>

int main(void) {
    uint8_t fault_mask = 0x00;
    fault_mask |= (1u << 0);   // 置位 bit0（模拟故障标志）
    fault_mask |= (1u << 3);   // 置位 bit3（模拟限功标志）
    printf("置位 bit0 与 bit3 后: 0x%02X\\n", fault_mask);
    fault_mask &= ~(1u << 0);  // 清除 bit0
    printf("清除 bit0 后: 0x%02X\\n", fault_mask);
    return 0;
}
`
  },
  {
    id: 'struct_fn',
    label: '案例 2：函数与结构体打包',
    code: `#include <stdio.h>
#include <stdint.h>

typedef struct {
    uint16_t speed_x10;
    uint8_t soc_x2;
} DashStatus;

void print_status(DashStatus st) {
    printf("车速=%.1f km/h, SOC=%.1f%%\\n", st.speed_x10 * 0.1, st.soc_x2 * 0.5);
}

int main(void) {
    DashStatus s = { 450, 168 };
    print_status(s);
    return 0;
}
`
  },
  {
    id: 'loop_arr',
    label: '案例 3：数组滤波求平均',
    code: `#include <stdio.h>

int avg4(const int samples[4]) {
    int sum = 0;
    for (int i = 0; i < 4; i++) {
        sum += samples[i];
    }
    return sum / 4;
}

int main(void) {
    int adc[4] = { 1200, 1220, 1210, 1230 };
    printf("ADC 4 次均值 = %d\\n", avg4(adc));
    return 0;
}
`
  }
];

export class CRunnerClient {
  constructor({ timeoutMs = 3000 } = {}) {
    this.timeoutMs = timeoutMs;
    this.worker = null;
    this.activeRunId = 0;
    this.execTimer = null;
    this.pendingResolve = null;
  }

  ensureWorker() {
    if (!this.worker) {
      // 使用相对路径，保证部署在任意子目录下也能正常加载 Worker
      this.worker = new Worker('./c-worker.js', { type: 'module' });
    }
    return this.worker;
  }

  clearExecTimer() {
    if (this.execTimer) {
      clearTimeout(this.execTimer);
      this.execTimer = null;
    }
  }

  abort(reason = '已手动中止隔离 Worker') {
    this.clearExecTimer();
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.pendingResolve) {
      const resolve = this.pendingResolve;
      this.pendingResolve = null;
      resolve({
        ok: false,
        aborted: true,
        timedOut: false,
        compileSuccess: false,
        exitCode: 130,
        stdout: '',
        stderr: reason,
        compileTimeMs: 0,
        runTimeMs: 0
      });
    }
  }

  run(code, { onStatus, onProgress } = {}) {
    if (this.pendingResolve) {
      this.abort('已中止上一次运行');
    }

    if (window.location.protocol === 'file:') {
      return Promise.resolve({
        ok: false,
        assetError: true,
        aborted: false,
        timedOut: false,
        compileSuccess: false,
        exitCode: 1,
        stdout: '',
        stderr:
          '当前通过 file:// 直接打开本地文件，浏览器会阻止 Web Worker 与 WASM 加载。\n不影响主线学课与自检：可上传静态托管后使用，或用本地任意静态服务器打开。',
        compileTimeMs: 0,
        runTimeMs: 0
      });
    }

    const runId = ++this.activeRunId;
    let worker;
    try {
      worker = this.ensureWorker();
    } catch (err) {
      return Promise.resolve({
        ok: false,
        assetError: true,
        aborted: false,
        timedOut: false,
        compileSuccess: false,
        exitCode: 1,
        stdout: '',
        stderr: `无法初始化静态 C 编译 Worker（不影响主线学课与自检）：${err?.message || err}`,
        compileTimeMs: 0,
        runTimeMs: 0
      });
    }

    return new Promise((resolve) => {
      this.pendingResolve = resolve;

      worker.onerror = (err) => {
        if (runId !== this.activeRunId) return;
        this.clearExecTimer();
        if (this.worker) {
          this.worker.terminate();
          this.worker = null;
        }
        this.pendingResolve = null;
        resolve({
          ok: false,
          assetError: true,
          aborted: false,
          timedOut: false,
          compileSuccess: false,
          exitCode: 1,
          stdout: '',
          stderr: `静态 C 编译资源加载或 Worker 运行失败（不影响主线学习与自检）：${err?.message || '请确认 ./c-worker.js 与 ./vendor/clang/ 已随静态站点上传'}`,
          compileTimeMs: 0,
          runTimeMs: 0
        });
      };

      worker.onmessage = (event) => {
        const data = event.data || {};
        if (data.runId !== runId) return;

        if (data.type === 'status') {
          if (onStatus) onStatus(data);
          if (data.phase === 'running') {
            this.clearExecTimer();
            this.execTimer = setTimeout(() => {
              if (runId !== this.activeRunId || !this.pendingResolve) return;
              if (this.worker) {
                this.worker.terminate();
                this.worker = null;
              }
              const r = this.pendingResolve;
              this.pendingResolve = null;
              r({
                ok: false,
                aborted: true,
                timedOut: true,
                compileSuccess: true,
                exitCode: 124,
                stdout: '',
                stderr: `运行超时（>${Math.round(this.timeoutMs / 1000)}s），已强制终止沙箱 Worker。`,
                compileTimeMs: 0,
                runTimeMs: this.timeoutMs
              });
            }, this.timeoutMs);
          }
          return;
        }

        if (data.type === 'progress') {
          if (onProgress) onProgress(data.percent);
          return;
        }

        if (data.type === 'done') {
          this.clearExecTimer();
          this.pendingResolve = null;
          resolve(data);
        }
      };

      worker.postMessage({ runId, code });
    });
  }
}
