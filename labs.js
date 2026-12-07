import { SHARED_MOCK_DBC } from './curriculum.js';

export function parseHexBytes(hexStr) {
  const tokens = String(hexStr || '')
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (tokens.length === 0) return new Array(8).fill(0);
  const out = [];
  for (let i = 0; i < 8; i++) {
    const tok = tokens[i] ?? '00';
    if (!/^[0-9a-fA-F]{1,2}$/.test(tok)) {
      throw new Error(`第 ${i + 1} 个字节 "${tok}" 不是合法十六进制（应为 00~FF）`);
    }
    out.push(parseInt(tok, 16));
  }
  return out;
}

export function formatHexBytes(bytes) {
  return bytes.map((b) => (b & 0xff).toString(16).toUpperCase().padStart(2, '0')).join(' ');
}

export function decodeSignal(bytes, sig, endianMode = 'dbc') {
  const effectiveEndian = endianMode === 'dbc' ? sig.endian : endianMode;
  let raw = 0;
  if (sig.lengthBits === 8) {
    raw = bytes[sig.startByte] ?? 0;
  } else if (sig.lengthBits === 16) {
    const b0 = bytes[sig.startByte] ?? 0;
    const b1 = bytes[sig.startByte + 1] ?? 0;
    raw = effectiveEndian === 'motorola' ? (b0 << 8) | b1 : (b1 << 8) | b0;
  } else {
    raw = bytes[sig.startByte] ?? 0;
  }

  const physicalRaw = raw * sig.scale + sig.offset;
  const physical = Math.round(physicalRaw * 1000) / 1000;
  const display = sig.enumMap ? `${physical} (${sig.enumMap[physical] || 'UNKNOWN'})` : `${physical}${sig.unit ? ' ' + sig.unit : ''}`;

  return {
    name: sig.name,
    label: sig.label,
    endianUsed: effectiveEndian,
    raw,
    physical,
    display
  };
}

export function decodeMessageWithSharedDbc(idNum, bytes, { endianMode = 'dbc', elapsedMs = 20 } = {}) {
  const msgDef = SHARED_MOCK_DBC.messages.find((m) => m.idNum === idNum);
  if (!msgDef) {
    return {
      known: false,
      idHex: `0x${idNum.toString(16).toUpperCase()}`,
      timedOut: false,
      signals: []
    };
  }
  const timedOut = Number(elapsedMs) > msgDef.timeoutMs;
  const signals = msgDef.signals.map((sig) => decodeSignal(bytes, sig, endianMode));
  return {
    known: true,
    msgDef,
    idHex: msgDef.idHex,
    timedOut,
    elapsedMs: Number(elapsedMs),
    signals
  };
}

export function encodeDashStatusFrame({ speedKmh = 45, socPct = 84, vcuStateCode = 3, faultMask = 0, aliveCounter = 1 }) {
  const bytes = new Array(8).fill(0);
  const speedRaw = Math.max(0, Math.min(65535, Math.round(speedKmh / 0.1)));
  bytes[0] = speedRaw & 0xff;
  bytes[1] = (speedRaw >> 8) & 0xff;
  bytes[2] = Math.max(0, Math.min(200, Math.round(socPct / 0.5)));
  bytes[3] = vcuStateCode & 0xff;
  bytes[4] = faultMask & 0xff;
  bytes[5] = aliveCounter & 0xff;
  return bytes;
}

export function encodeDriveCmdFrame({ powerLimitKw = 78.0, torqueNm = 45.0, throttlePct = 30, brakeActive = false }) {
  const bytes = new Array(8).fill(0);
  // PowerLimit_kW: Motorola Big-Endian at Byte0..1
  const pwrRaw = Math.max(0, Math.min(65535, Math.round(powerLimitKw / 0.1)));
  bytes[0] = (pwrRaw >> 8) & 0xff;
  bytes[1] = pwrRaw & 0xff;
  // TorqueCmd_Nm: Intel Little-Endian at Byte2..3, offset -100, scale 0.1
  const trqRaw = Math.max(0, Math.min(65535, Math.round((torqueNm + 100) / 0.1)));
  bytes[2] = trqRaw & 0xff;
  bytes[3] = (trqRaw >> 8) & 0xff;
  // ThrottlePct: Byte4 scale 0.5
  bytes[4] = Math.max(0, Math.min(200, Math.round(throttlePct / 0.5)));
  // BrakeActive: Byte5
  bytes[5] = brakeActive ? 1 : 0;
  return bytes;
}

/**
 * 纯前端教学 VCU 状态机与共享仿真 CAN 总线（Stage 4 与 Stage 5 共用同一份 DBC 报文）
 */
export function createSharedSimBus() {
  const state = {
    apps1: 0,
    apps2: 0,
    brake: false,
    rtdRequested: false,
    rtdActive: false,
    powerLimitKw: 78.0,
    busVoltageV: 350,
    socPct: 84.0,
    canTimeoutInjected: false,
    aliveCounter: 1,
    latestFrames: {},
    logs: []
  };

  function stepVcuSimulation(actionLabel = '周期采样更新') {
    state.aliveCounter = (state.aliveCounter + 1) & 0xff;
    const appsDiff = Math.abs(state.apps1 - state.apps2);
    const appsMismatch = appsDiff > 10; // 示例阈值：10% 偏差（来自原团队 PPT 教学示例）
    const meanThrottle = Math.round(((state.apps1 + state.apps2) / 2) * 10) / 10;
    const brakeThrottleConflict = state.brake && meanThrottle > 25;

    let faultMask = 0;
    if (appsMismatch) faultMask |= 1 << 0;
    if (brakeThrottleConflict) faultMask |= 1 << 1;
    if (state.canTimeoutInjected) faultMask |= 1 << 2;

    if (appsMismatch || state.canTimeoutInjected) {
      state.rtdActive = false;
    }

    let vcuStateCode = 1; // STANDBY
    if (appsMismatch || state.canTimeoutInjected) {
      vcuStateCode = 4; // FAULT_SHUTDOWN
    } else if (state.rtdActive) {
      vcuStateCode = 3; // RTD_ACTIVE
    } else if (state.brake && meanThrottle <= 5) {
      vcuStateCode = 2; // READY（满足踩刹车+油门归零前提）
    }

    // 模拟限功输出（教学示例，不代表实车电驱参数）
    let rawTorqueNm = 0;
    let limited = false;
    if (state.rtdActive && !brakeThrottleConflict && !appsMismatch) {
      const requestedTorque = (meanThrottle / 100) * 180; // 示例最大请求扭矩 180 N·m
      const maxTorqueUnderPower = Math.max(0, (state.powerLimitKw * 1000) / 550); // 示意功率封顶折算（85% 时即会触发 78kW 示范限功）
      if (requestedTorque > maxTorqueUnderPower) {
        rawTorqueNm = Math.round(maxTorqueUnderPower * 10) / 10;
        limited = true;
        faultMask |= 1 << 3;
      } else {
        rawTorqueNm = Math.round(requestedTorque * 10) / 10;
      }
    }

    const speedKmh = state.rtdActive && !brakeThrottleConflict && !appsMismatch
      ? Math.round(rawTorqueNm * 0.65 * 10) / 10
      : 0;

    const frame201 = encodeDashStatusFrame({
      speedKmh,
      socPct: state.socPct,
      vcuStateCode,
      faultMask,
      aliveCounter: state.aliveCounter
    });
    const frame202 = encodeDriveCmdFrame({
      powerLimitKw: state.powerLimitKw,
      torqueNm: rawTorqueNm,
      throttlePct: meanThrottle,
      brakeActive: state.brake
    });

    const elapsedMs = state.canTimeoutInjected ? 350 : 20;
    const decoded201 = decodeMessageWithSharedDbc(0x201, frame201, { endianMode: 'dbc', elapsedMs });
    const decoded202 = decodeMessageWithSharedDbc(0x202, frame202, { endianMode: 'dbc', elapsedMs });

    state.latestFrames = {
      0x201: { idHex: '0x201', bytes: frame201, hex: formatHexBytes(frame201), decoded: decoded201 },
      0x202: { idHex: '0x202', bytes: frame202, hex: formatHexBytes(frame202), decoded: decoded202 }
    };

    const timestamp = new Date().toLocaleTimeString('zh-CN', { hour12: false });
    state.logs.unshift({
      timestamp,
      action: actionLabel,
      idHex: '0x201',
      hex: formatHexBytes(frame201),
      speedKmh,
      socPct: state.socPct,
      vcuState: decoded201.signals.find((s) => s.name === 'VcuState')?.display || String(vcuStateCode),
      faultMask: `0x${faultMask.toString(16).toUpperCase().padStart(2, '0')}`,
      torqueNm: rawTorqueNm,
      limited,
      timedOut: state.canTimeoutInjected
    });
    if (state.logs.length > 30) state.logs.length = 30;

    return {
      appsDiff,
      appsMismatch,
      brakeThrottleConflict,
      meanThrottle,
      faultMask,
      vcuStateCode,
      vcuStateLabel: decoded201.signals.find((s) => s.name === 'VcuState')?.display || '',
      rawTorqueNm,
      limited,
      speedKmh,
      decoded201,
      decoded202
    };
  }

  function tryTriggerRtd() {
    const appsDiff = Math.abs(state.apps1 - state.apps2);
    const meanThrottle = (state.apps1 + state.apps2) / 2;
    if (state.canTimeoutInjected || appsDiff > 10) {
      state.rtdActive = false;
      return { ok: false, reason: '存在模拟故障或踏板超差，禁止进入 RTD_ACTIVE。' };
    }
    if (!state.brake) {
      return { ok: false, reason: '请先勾选「踩下刹车」，再点 RTD 启动。' };
    }
    if (meanThrottle > 5) {
      return { ok: false, reason: '油门尚未回零（>5%），安全互锁禁止直接启动 RTD。' };
    }
    state.rtdActive = true;
    return { ok: true, reason: '满足踩刹车+油门归零，已模拟进入 RTD_ACTIVE（虚拟蜂鸣提示 2s）！' };
  }

  // 初始化推入第一条默认报文，确保阶段 5 立即可见解码结果
  const initialSummary = stepVcuSimulation('初始化仿真总线');

  return {
    state,
    stepVcuSimulation,
    tryTriggerRtd,
    initialSummary
  };
}
