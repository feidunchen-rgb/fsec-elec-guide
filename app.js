import { ELECTIVES, ENTRY_LEVELS, MAIN_STAGES, SHARED_MOCK_DBC, VIDEO_RECOMMENDATIONS, MOTOR_SHORT_PATH, ELECTIVE_CHECKPOINTS } from './curriculum.js?v=20261213-focus';
import {
  buildBackupJsonString,
  buildShortReportMarkdown,
  computeNextRecommendation,
  createDefaultProgress,
  getRecommendedStartStage,
  loadProgress,
  parseAndValidateBackupJson,
  saveProgress
} from './storage.js?v=20261213-focus';
import { C_PRESETS, CRunnerClient } from './c-runner.js';
import {
  createSharedSimBus,
  decodeMessageWithSharedDbc,
  encodeDashStatusFrame,
  encodeDriveCmdFrame,
  formatHexBytes,
  parseHexBytes
} from './labs.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function todayStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const SHORT_FOLDER_DESC = {
  'stage-1-c': '函数、数组、结构体与位运算掩码（有基础可跳）',
  'stage-2-stm32': 'HAL / 标准库二选一：GPIO、定时、ADC+DMA、串口',
  'stage-3-can-dbc': 'CAN 帧格式、大小端解包、缩放与超时（无硬件可练）',
  'stage-4-vcu': 'FreeRTOS 任务队列与 VCU 双踏板 / RTD / 限功模拟',
  'stage-5-dash-log': '共用同一模拟 DBC 解码仪表与日志（含 Git 旁注）'
};

let progress = loadProgress();
let detailExpanded = false;

function parseStageFromLocation() {
  const h = window.location.hash || '';
  const m = h.match(/^#\/?stage\/([a-z0-9-]+)$/i);
  if (m && MAIN_STAGES.some((s) => s.id === m[1])) {
    return m[1];
  }
  return null;
}

function syncViewFromLocation(shouldRender = true) {
  const hashStageId = parseStageFromLocation();
  if (hashStageId) {
    progress.activeStageId = hashStageId;
    detailExpanded = true;
    progress = saveProgress(progress);
  } else {
    detailExpanded = false;
  }
  if (shouldRender) {
    renderAll();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

const cRunner = new CRunnerClient({ timeoutMs: 3000 });
const simBus = createSharedSimBus();

let cCodeDraft = C_PRESETS[0].code;
const quizDrafts = new Map(); // Same-tab drafts; not exported or counted as completed.
let cRunId = 0;
let cRunning = false;
let cLastOutput = { status: '未运行（可直接点「运行代码」，资源加载失败也不阻断主线）', stdout: '', stderr: '', assetError: false };
let stm32AdcRaw = 2048;
const canLabState = {
  selectedId: 0x201,
  hexInput: formatHexBytes(encodeDashStatusFrame({ speedKmh: 45, socPct: 84, vcuStateCode: 3, faultMask: 0, aliveCounter: 12 })),
  endianMode: 'dbc',
  elapsedMs: 20,
  parseError: ''
};
let vcuActionNotice = '提示：先勾选「踩下刹车」，确保油门 ≤ 5% 再点「RTD 启动」。';

function showToast(msg, kind = 'info') {
  const banner = document.getElementById('toastBanner');
  const textEl = document.getElementById('toastText');
  banner.className = 'toast-banner';
  if (kind === 'error') banner.classList.add('toast-error');
  if (kind === 'ok') banner.classList.add('toast-ok');
  textEl.textContent = msg;
  banner.classList.remove('hidden');
}

function hideToast() {
  document.getElementById('toastBanner').classList.add('hidden');
}

function getStageStatusInfo(stageId) {
  const passed = progress.passedStageIds.includes(stageId);
  const learned = progress.learnedStageIds.includes(stageId);
  const quiz = progress.quizResults[stageId];
  if (passed) return { key: 'passed', text: '✓ 已完成', badgeClass: 'badge-passed' };
  if (quiz && !quiz.passed) return { key: 'review', text: '↻ 待复习', badgeClass: 'badge-review' };
  if (learned) return { key: 'learned', text: '● 已学待测', badgeClass: 'badge-review' };
  return { key: 'pending', text: '○ 未开始', badgeClass: 'badge-pending' };
}

function openStageDetail(stageId, scrollIntoView = true) {
  progress.activeStageId = stageId;
  detailExpanded = true;
  progress = saveProgress(progress);
  const targetHash = `#/stage/${stageId}`;
  if (window.location.hash !== targetHash) {
    window.history.pushState({ view: 'course', stageId }, '', targetHash);
  }
  renderAll();
  if (scrollIntoView) {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
}

function navigateToOverview() {
  detailExpanded = false;
  if (window.location.hash && window.location.hash !== '#/' && window.location.hash !== '#') {
    window.history.pushState({ view: 'home' }, '', '#/');
  }
  renderAll();
  window.scrollTo({ top: 0, behavior: 'auto' });
}

function renderRailsAndTaskStrip() {
  // Left rail stage navigation
  const railList = document.getElementById('railStageList');
  railList.innerHTML = MAIN_STAGES.map((s, index) => {
    const active = detailExpanded && s.id === progress.activeStageId ? 'active' : '';
    return `<button type="button" class="rail-link ${active}" data-rail-stage="${escapeHtml(s.id)}" ${active ? 'aria-current="page"' : ''}><span class="rail-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span>${escapeHtml(s.shortName.replace(/^\d+\.\s*/, ""))}</button>`;
  }).join('');

  railList.querySelectorAll('[data-rail-stage]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mobileDrawer = document.getElementById('mobileNavDrawer');
      if (mobileDrawer) mobileDrawer.open = false;
      openStageDetail(btn.getAttribute('data-rail-stage'));
    });
  });

  document.getElementById("btnOverviewFolders").classList.toggle("overview-current", !detailExpanded);

  // Top horizontal task strip (single "继续学习" CTA)
  const activeStage = MAIN_STAGES.find((s) => s.id === progress.activeStageId) || MAIN_STAGES[0];
  const currentEntry = ENTRY_LEVELS.find((e) => e.id === progress.entryLevel) || ENTRY_LEVELS[0];
  document.getElementById('taskStripStageTitle').textContent = activeStage.title;
  document.getElementById('taskStripDesc').textContent = `${currentEntry.badge} · ${activeStage.acceptance}`;

  const group = document.getElementById('entryPickerGroup');
  group.innerHTML = ENTRY_LEVELS.map((item) => {
    const active = item.id === progress.entryLevel ? 'active' : '';
    return `<button type="button" class="entry-btn ${active}" data-entry-id="${escapeHtml(item.id)}">${escapeHtml(item.label)}</button>`;
  }).join('');

  group.querySelectorAll('[data-entry-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-entry-id');
      progress.entryLevel = id;
      progress.activeStageId = getRecommendedStartStage(id);
      progress = saveProgress(progress);
      renderAll();
      showToast(`已切换起点为「${ENTRY_LEVELS.find((x) => x.id === id)?.label || id}」。`, 'ok');
    });
  });

  // Right narrow progress panel (ONLY progress, review items, next step)
  const passedCount = progress.passedStageIds.length;
  const learnedCount = progress.learnedStageIds.length;
  document.getElementById('rightProgressRatio').textContent = `${passedCount} / ${MAIN_STAGES.length} 已完成`;
  document.getElementById('rightLearnedRatio').textContent = `已标已学 ${learnedCount} / ${MAIN_STAGES.length}`;
  document.getElementById('rightProgressFill').style.width = `${Math.round((passedCount / MAIN_STAGES.length) * 100)}%`;

  const reviewItems = [];
  for (const s of MAIN_STAGES) {
    const q = progress.quizResults[s.id];
    if (q && !q.passed && Array.isArray(q.wrongItems)) {
      for (const w of q.wrongItems) {
        reviewItems.push(`${s.shortName}：${w.hint}`);
      }
    }
  }
  const reviewListEl = document.getElementById('rightReviewList');
  reviewListEl.innerHTML = reviewItems.length
    ? reviewItems.slice(0, 4).map((txt) => `<li>${escapeHtml(txt)}</li>`).join('')
    : '<li class="muted-small">暂无待复习项</li>';

  document.getElementById('rightNextText').textContent = computeNextRecommendation(progress);
  document.getElementById('stuckNoteInput').value = progress.stuckNote || '';
}

function renderFolderGrid() {
  const grid = document.getElementById('folderGrid');
  grid.innerHTML = MAIN_STAGES.map((stage, index) => {
    const isCurrent = stage.id === progress.activeStageId;
    const st = getStageStatusInfo(stage.id);
    const quiz = progress.quizResults[stage.id];
    const quizMini = quiz ? `自检 ${quiz.score}/${quiz.total}` : '未自检';

    return `<button type="button" class="folder-card ${isCurrent ? 'is-current' : ''}" data-folder-stage="${escapeHtml(stage.id)}">
      <div class="course-index" aria-hidden="true"><span class="course-number">STAGE / ${String(index + 1).padStart(2, '0')}</span><span class="course-arrow">↗</span></div>
      <div class="folder-head-row">
        <div class="folder-title">${escapeHtml(stage.shortName)}</div>
        ${isCurrent ? '<span class="folder-current-tag">当前阶段</span>' : ''}
      </div>
      <p class="folder-desc">${escapeHtml(SHORT_FOLDER_DESC[stage.id] || stage.suitableFor)}</p>
      <div class="folder-progress-row">
        <span class="badge ${st.badgeClass}">${escapeHtml(st.text)}</span>
        <span class="folder-quiz-mini">${escapeHtml(quizMini)}</span>
      </div>
    </button>`;
  }).join('');

  grid.querySelectorAll('[data-folder-stage]').forEach((card) => {
    card.addEventListener('click', () => {
      openStageDetail(card.getAttribute('data-folder-stage'));
    });
  });
}

function renderBilibiliLink(rawUrl, label, buttonClass) {
  let url;
  try { url = new URL(rawUrl); } catch { return ''; }
  if (url.protocol !== 'https:' || !['www.bilibili.com', 'm.bilibili.com', 'b23.tv', 'search.bilibili.com'].includes(url.hostname) || url.username || url.password) return '';
  const href = escapeHtml(url.href);
  return `<div class="course-link-actions">
    <a class="${buttonClass}" href="${href}" data-bilibili-link>${escapeHtml(label)}</a>
    <details class="course-link-copy"><summary>复制链接</summary>
      <label>视频网址 <input type="url" readonly value="${href}"></label>
      <button type="button" class="btn btn-outline btn-xs" data-copy-bilibili>复制</button>
      <span class="muted-small" role="status"></span>
    </details>
  </div>`;
}

function setBilibiliLinkTargets(root = document) {
  const sameTab = /MicroMessenger|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
    || window.matchMedia('(any-pointer: coarse), (max-width: 720px)').matches;
  root.querySelectorAll('a[data-bilibili-link]').forEach((link) => {
    link.target = sameTab ? '_self' : '_blank';
    link.rel = 'noopener noreferrer';
  });
}

function videoRecommendation(raw, resourceId) {
  const url = new URL(raw, location.href);
  const bv = url.pathname.match(/\/(BV[0-9A-Za-z]+)(?:\/|$)/)?.[1];
  if (!bv) return null;
  const alternate = resourceId === 'res-stm32-hal-ref' ? ['已选 4 节约 48 分钟', '入门', 3, '标准库已学过的话，只在切到 HAL 时补配置和 API。']
    : resourceId === 'res-stm32-jiangxie-ref' ? ['已核两节约 67 分钟', '基础', 3, '只在接手标准库工程时选看，不重复刷。'] : null;
  return alternate || VIDEO_RECOMMENDATIONS[bv + ':' + url.searchParams.get('p')] || VIDEO_RECOMMENDATIONS[bv] || null;
}

function recommendationLine(rec) {
  if (!rec) return '';
  const [watch, difficulty, score, reason] = rec;
  return '<p class="resource-meta">' + escapeHtml(watch + ' · ' + difficulty + ' · 推荐 ' + score + '/5｜' + reason) + '</p>';
}

function renderResourceBlock(res, isPrimary) {
  const titleBadge = isPrimary
    ? '<span class="badge badge-rec">主推 1 套</span>'
    : '<span class="badge">备选 / 补充</span>';
  const linkArea = res.verified && res.url
    ? (res.linkLabel && res.url === 'https://www.csselectronics.com/pages/can-dbc-file-database-intro'
      ? '<a class="btn btn-outline btn-sm" target="_blank" rel="noopener noreferrer" href="' + escapeHtml(res.url) + '">' + escapeHtml(res.linkLabel) + '</a>'
      : renderBilibiliLink(res.url, '打开 B 站课程', 'btn btn-teal btn-sm'))
    : `<span class="badge badge-failed">待补直达链接（不冒充直达）</span>`;

  return `<div class="${isPrimary ? 'resource-box' : 'alt-item'}">
    <div class="resource-box-head">
      <div>
        ${titleBadge}
        <span class="resource-title"> ${escapeHtml(res.courseName)}</span>
        <span class="muted-small">（作者/来源：${escapeHtml(res.author)}）</span>
      </div>
      ${linkArea}
    </div>
    <p class="resource-meta"><strong>看哪些：</strong>${escapeHtml(res.episode)}</p>
    ${recommendationLine(res.url && videoRecommendation(res.url, res.id)) || '<p class="resource-meta">' + escapeHtml(res.durationNote) + '</p>'}
  </div>`;
}

function paintCOutput() {
  const run = document.getElementById('btnRunC');
  const status = document.getElementById('cRunStatus');
  const out = document.getElementById('cTerminalOut');
  const banner = document.getElementById('cAssetErrorBanner');
  if (!run || !status || !out || !banner) return;
  run.disabled = cRunning;
  run.setAttribute('aria-busy', String(cRunning));
  status.textContent = cLastOutput.status;
  banner.classList.toggle('hidden', !cLastOutput.assetError);
  banner.textContent = cLastOutput.assetError ? cLastOutput.stderr : '';
  out.textContent = cLastOutput.stdout || '（标准输出 stdout 将显示在这里）';
  if (cLastOutput.stderr && !cLastOutput.assetError) {
    const err = document.createElement('div');
    err.className = 'terminal-err';
    err.textContent = cLastOutput.stderr;
    out.append(err);
  }
}

function renderStageLabHtml(stage) {
  if (stage.labType === 'c_sandbox') {
    const presetButtons = C_PRESETS.map(
      (p) => `<button type="button" class="btn btn-outline btn-xs" data-c-preset="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`
    ).join('');
    const assetBanner = `<div id="cAssetErrorBanner" class="asset-alert${cLastOutput.assetError ? '' : ' hidden'}" role="status">${escapeHtml(cLastOutput.assetError ? cLastOutput.stderr : '')}</div>`;

    return `<div class="lab-box">
      <div class="lab-head">
        <h4>阶段 1 交互实验：静态浏览器 C 沙箱（@yowasp/clang WASM，无服务端编译）</h4>
        <span class="muted-small">资源加载失败时有明确提示，不阻断主线推进</span>
      </div>
      ${assetBanner}
      <div class="lab-toolbar">${presetButtons}</div>
      <textarea id="cCodeEditor" class="code-editor" spellcheck="false" aria-label="C 语言练习代码编辑框">${escapeHtml(cCodeDraft)}</textarea>
      <div class="lab-toolbar">
        <button type="button" id="btnRunC" class="btn btn-primary btn-sm">编译并运行 C 代码</button>
        <button type="button" id="btnStopC" class="btn btn-outline btn-sm">强停 Worker</button>
        <span id="cRunStatus" class="muted-small" role="status">${escapeHtml(cLastOutput.status)}</span>
      </div>
      <div class="terminal-out" id="cTerminalOut">${escapeHtml(cLastOutput.stdout || '（标准输出 stdout 将显示在这里）')}${
        cLastOutput.stderr && !cLastOutput.assetError ? `<div class="terminal-err">${escapeHtml(cLastOutput.stderr)}</div>` : ''
      }</div>
    </div>`;
  }

  if (stage.labType === 'stm32_checklist') {
    const voltage = ((stm32AdcRaw / 4095) * 3.3).toFixed(2);
    const pct = Math.round((stm32AdcRaw / 4095) * 100);
    return `<div class="lab-box">
      <div class="lab-head">
        <h4>阶段 2 出口对照台：ADC+DMA 定时采样 → 串口输出流程与时序波形</h4>
        <span class="badge">模拟板载采样流程</span>
      </div>
      <div class="sim-grid">
        <div class="sim-panel">
          <div class="range-row">
            <label for="stm32AdcSlider">模拟电位器 ADC 采样值：<strong>${stm32AdcRaw}</strong> / 4095（对应 ${pct}%）</label>
            <input id="stm32AdcSlider" type="range" min="0" max="4095" step="1" value="${stm32AdcRaw}" />
          </div>
          <p class="muted-small prose-measure">推荐实操验证链：电位器 → ADC1+DMA → TIM 20ms → USART1 打印至串口助手。</p>
        </div>
        <div class="sim-panel">
          <h5>模拟串口调试助手输出预览（115200 bps）</h5>
          <div class="terminal-out">[TIM 20ms] ADC_RAW=${stm32AdcRaw}, Volt=${voltage}V, Pct=${pct}%</div>
        </div>
      </div>
      <div class="waveform-card" aria-label="STM32 定时采样与串口输出时序波形图">
        <div class="muted-small" style="margin-bottom:6px;"><strong>波形示意图：</strong>TIM 20ms 周期触发 → ADC 采样 + DMA 静默搬运 → USART1 异步发送（不卡主循环）</div>
        <svg viewBox="0 0 880 120" xmlns="http://www.w3.org/2000/svg" role="img">
          <rect x="0" y="0" width="880" height="120" fill="#F8FAFC" rx="6"/>
          <text x="14" y="28" font-size="12" font-weight="700" fill="#0F172A">TIM 20ms 节拍</text>
          <polyline points="120,32 180,32 180,14 205,14 205,32 450,32 450,14 475,14 475,32 720,32 720,14 745,14 745,32 860,32" fill="none" stroke="#1D4ED8" stroke-width="2.2"/>
          <text x="14" y="66" font-size="12" font-weight="700" fill="#0F172A">ADC + DMA</text>
          <rect x="208" y="49" width="74" height="20" rx="4" fill="#DCEAFF" stroke="#2563EB"/>
          <text x="220" y="63" font-size="11" fill="#1E3A8A">DMA 搬运</text>
          <rect x="478" y="49" width="74" height="20" rx="4" fill="#DCEAFF" stroke="#2563EB"/>
          <text x="490" y="63" font-size="11" fill="#1E3A8A">DMA 搬运</text>
          <rect x="748" y="49" width="74" height="20" rx="4" fill="#DCEAFF" stroke="#2563EB"/>
          <text x="760" y="63" font-size="11" fill="#1E3A8A">DMA 搬运</text>
          <text x="14" y="102" font-size="12" font-weight="700" fill="#0F172A">USART TX 帧</text>
          <polyline points="120,88 286,88 292,106 308,106 314,88 328,106 346,88 362,106 382,88 556,88 562,106 582,88 602,106 622,88 640,88 860,88" fill="none" stroke="#0F766E" stroke-width="2.2"/>
          <text x="392" y="103" font-size="11" fill="#0F766E">打印数值 (${voltage}V)</text>
        </svg>
      </div>
    </div>`;
  }

  if (stage.labType === 'can_dbc_lab') {
    const decoded = (() => {
      try {
        const bytes = parseHexBytes(canLabState.hexInput);
        canLabState.parseError = '';
        return decodeMessageWithSharedDbc(canLabState.selectedId, bytes, {
          endianMode: canLabState.endianMode,
          elapsedMs: canLabState.elapsedMs
        });
      } catch (err) {
        canLabState.parseError = err.message;
        return null;
      }
    })();

    const dbcRows = SHARED_MOCK_DBC.messages.flatMap((m) =>
      m.signals.map(
        (s) => `<tr>
          <td><code>${escapeHtml(m.idHex)}</code> (${escapeHtml(m.name)})</td>
          <td><strong>${escapeHtml(s.label)}</strong> (<code>${escapeHtml(s.name)}</code>)</td>
          <td>${escapeHtml(s.endian === 'motorola' ? 'Motorola 大端' : 'Intel 小端')} · Byte${s.startByte}${s.lengthBits === 16 ? `~${s.startByte + 1}` : ''}</td>
          <td>Scale=${s.scale}, Offset=${s.offset} ${escapeHtml(s.unit)}</td>
          <td>${m.timeoutMs} ms</td>
        </tr>`
      )
    ).join('');

    const signalResultRows = decoded?.known
      ? decoded.signals
          .map(
            (sig) => `<tr>
              <td><strong>${escapeHtml(sig.label)}</strong> (<code>${escapeHtml(sig.name)}</code>)</td>
              <td>${escapeHtml(sig.endianUsed === 'motorola' ? 'Motorola 大端' : 'Intel 小端')}</td>
              <td><code>${sig.raw}</code> (0x${sig.raw.toString(16).toUpperCase()})</td>
              <td><strong>${escapeHtml(sig.display)}</strong></td>
            </tr>`
          )
          .join('')
      : '';

    return `<div class="lab-box">
      <div class="lab-head">
        <h4>阶段 3 交互实验：虚构 CAN 帧与 DBC 解码练习（无硬件可做）</h4>
        <span class="badge">与阶段 4 / 5 共用同一份 DBC</span>
      </div>
      <p class="muted-small prose-measure">${escapeHtml(SHARED_MOCK_DBC.disclaimer)}</p>

      <div class="waveform-card" aria-label="CAN 总线差分电平与标准帧结构波形图">
        <div class="muted-small" style="margin-bottom:6px;"><strong>CAN 差分电平与标准帧结构图：</strong>隐性(逻辑1)=CANH/CANL 约 2.5V；显性(逻辑0)=CANH≈3.5V、CANL≈1.5V（压差 ~2V）</div>
        <svg viewBox="0 0 880 132" xmlns="http://www.w3.org/2000/svg" role="img">
          <rect x="0" y="0" width="880" height="132" fill="#F8FAFC" rx="6"/>
          <text x="14" y="34" font-size="12" font-weight="700" fill="#1D4ED8">CAN_H</text>
          <polyline points="85,48 130,48 140,22 210,22 220,48 270,48 280,22 460,22 470,48 680,48 690,22 760,22 770,48 860,48" fill="none" stroke="#1D4ED8" stroke-width="2.4"/>
          <text x="14" y="66" font-size="12" font-weight="700" fill="#0F766E">CAN_L</text>
          <polyline points="85,54 130,54 140,80 210,80 220,54 270,54 280,80 460,80 470,54 680,54 690,80 760,80 770,54 860,54" fill="none" stroke="#0F766E" stroke-width="2.4"/>
          <rect x="85" y="92" width="60" height="24" rx="4" fill="#E2E8F0" stroke="#94A3B8"/><text x="97" y="108" font-size="11" fill="#0F172A">SOF</text>
          <rect x="149" y="92" width="136" height="24" rx="4" fill="#DCEAFF" stroke="#2563EB"/><text x="163" y="108" font-size="11" font-weight="700" fill="#1E3A8A">11-bit CAN ID</text>
          <rect x="289" y="92" width="76" height="24" rx="4" fill="#E2E8F0" stroke="#94A3B8"/><text x="303" y="108" font-size="11" fill="#0F172A">DLC (8B)</text>
          <rect x="369" y="92" width="260" height="24" rx="4" fill="#DCFCE7" stroke="#16A34A"/><text x="415" y="108" font-size="11" font-weight="700" fill="#166534">Data Payload (Byte0 ~ Byte7)</text>
          <rect x="633" y="92" width="120" height="24" rx="4" fill="#FEF3C7" stroke="#D97706"/><text x="655" y="108" font-size="11" fill="#92400E">CRC / ACK</text>
          <rect x="757" y="92" width="95" height="24" rx="4" fill="#E2E8F0" stroke="#94A3B8"/><text x="782" y="108" font-size="11" fill="#0F172A">EOF 帧尾</text>
        </svg>
      </div>

      <details class="alt-details">
        <summary>查看共用模拟整车 DBC 协议表（${escapeHtml(SHARED_MOCK_DBC.name)}）</summary>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead><tr><th>CAN ID</th><th>信号</th><th>字节序与字节位</th><th>缩放 / 偏移</th><th>超时阈值</th></tr></thead>
            <tbody>${dbcRows}</tbody>
          </table>
        </div>
      </details>

      <div class="lab-toolbar" style="margin-top:10px;">
        <button type="button" class="btn btn-outline btn-xs" id="btnCanPresetDash">加载预设：0x201 正常行车</button>
        <button type="button" class="btn btn-outline btn-xs" id="btnCanPresetCmd">加载预设：0x202 大端限功示例</button>
        <button type="button" class="btn btn-outline btn-xs" id="btnCanPresetFault">加载预设：0x201 故障激活</button>
      </div>

      <div class="sim-grid">
        <div class="sim-panel">
          <h5>输入模拟 CAN 帧参数</h5>
          <div class="range-row">
            <label for="canSelectId">CAN ID（标准 11-bit）：</label>
            <select id="canSelectId">
              <option value="513" ${canLabState.selectedId === 0x201 ? 'selected' : ''}>0x201 - VCU_DashStatus (超时 200ms)</option>
              <option value="514" ${canLabState.selectedId === 0x202 ? 'selected' : ''}>0x202 - VCU_DriveCmd (含 Motorola 大端)</option>
            </select>
          </div>
          <div class="range-row">
            <label for="canHexInput">8 字节 Payload（十六进制）：</label>
            <input id="canHexInput" type="text" style="width:100%;padding:6px 8px;font-family:Consolas,monospace;" value="${escapeHtml(canLabState.hexInput)}" />
          </div>
          <div class="range-row">
            <label for="canEndianSelect">字节序对照：</label>
            <select id="canEndianSelect">
              <option value="dbc" ${canLabState.endianMode === 'dbc' ? 'selected' : ''}>按 DBC 协议约定</option>
              <option value="intel" ${canLabState.endianMode === 'intel' ? 'selected' : ''}>强制 Intel 小端</option>
              <option value="motorola" ${canLabState.endianMode === 'motorola' ? 'selected' : ''}>强制 Motorola 大端</option>
            </select>
          </div>
          <div class="range-row">
            <label for="canElapsedRange">到达间隔：<strong>${canLabState.elapsedMs} ms</strong>（${
              decoded?.timedOut ? '<span style="color:#b91c1c;">已超 DBC 超时阈值！</span>' : '周期内正常'
            }）</label>
            <input id="canElapsedRange" type="range" min="10" max="400" step="10" value="${canLabState.elapsedMs}" />
          </div>
        </div>

        <div class="sim-panel">
          <h5>实时解包结果 ${decoded?.timedOut ? '<span class="badge badge-failed">CAN 超时告警</span>' : '<span class="badge badge-passed">帧在线</span>'}</h5>
          ${
            canLabState.parseError
              ? `<div class="asset-alert">${escapeHtml(canLabState.parseError)}</div>`
              : `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>信号</th><th>字节序</th><th>Raw</th><th>物理值</th></tr></thead><tbody>${signalResultRows}</tbody></table></div>`
          }
        </div>
      </div>
    </div>`;
  }

  if (stage.labType === 'vcu_sim_lab') {
    const s = simBus.state;
    const summary = simBus.stepVcuSimulation('实验台实时渲染');
    const frame201Hex = s.latestFrames[0x201]?.hex || '';
    const frame202Hex = s.latestFrames[0x202]?.hex || '';

    return `<div class="lab-box">
      <div class="lab-head">
        <h4>阶段 4 交互实验：FreeRTOS 任务与 VCU 控制逻辑模拟台</h4>
        <span class="badge badge-rec">实时驱动阶段 5 仪表</span>
      </div>
      <div class="safety-banner">
        <strong>安全与规则边界声明：</strong>本实验台为<strong>纯网页教学仿真</strong>，不上实车、不对真实设备发送控制指令；示例数值（10% 偏差 / 78.0 kW）仅源于 PPT 教学举例，<strong>不代表现行正式比赛规则</strong>，软件逻辑<strong>绝不能替代独立硬件安全回路</strong>。
      </div>

      <div class="sim-grid">
        <div class="sim-panel">
          <h5>输入模拟（踏板 / 刹车 / RTD / 故障）</h5>
          <div class="range-row">
            <label for="vcuApps1">APPS1 油门 1 路：<strong>${s.apps1}%</strong></label>
            <input id="vcuApps1" type="range" min="0" max="100" step="1" value="${s.apps1}" />
          </div>
          <div class="range-row">
            <label for="vcuApps2">APPS2 油门 2 路：<strong>${s.apps2}%</strong>（差值：${summary.appsDiff}%）</label>
            <input id="vcuApps2" type="range" min="0" max="100" step="1" value="${s.apps2}" />
          </div>
          <div class="range-row">
            <label for="vcuPowerLimit">示例限功阈值：<strong>${s.powerLimitKw} kW</strong></label>
            <input id="vcuPowerLimit" type="range" min="20" max="100" step="2" value="${s.powerLimitKw}" />
          </div>
          <div class="lab-toolbar">
            <label style="display:flex;align-items:center;gap:6px;font-size:0.84rem;"><input id="vcuBrakeCheck" type="checkbox" ${s.brake ? 'checked' : ''} /> 踩下刹车</label>
            <label style="display:flex;align-items:center;gap:6px;font-size:0.84rem;"><input id="vcuTimeoutCheck" type="checkbox" ${s.canTimeoutInjected ? 'checked' : ''} /> 注入 CAN 超时</label>
          </div>
          <div class="lab-toolbar">
            <button type="button" id="btnVcuSync35" class="btn btn-outline btn-xs">同步 35%</button>
            <button type="button" id="btnVcuSync85" class="btn btn-outline btn-xs">全油门 85%（限功示例）</button>
            <button type="button" id="btnVcuMismatch" class="btn btn-danger-ghost btn-xs">模拟超差</button>
            <button type="button" id="btnVcuReset" class="btn btn-outline btn-xs">归零复位</button>
            <button type="button" id="btnVcuRtd" class="btn btn-teal btn-sm">尝试触发 RTD 启动</button>
          </div>
        </div>

        <div class="sim-panel">
          <h5>VCU 状态机输出与实时 CAN 模拟帧</h5>
          <p><strong>当前状态：</strong><span class="badge ${
            summary.vcuStateCode === 4 ? 'badge-failed' : summary.vcuStateCode === 3 ? 'badge-passed' : 'badge-review'
          }">${escapeHtml(summary.vcuStateLabel)}</span></p>
          <p class="muted-small">${escapeHtml(vcuActionNotice)}</p>
          <ul class="muted-small" style="padding-left:18px;margin:6px 0;">
            <li>计算输出扭矩：<strong>${summary.rawTorqueNm} N·m</strong> ${summary.limited ? '（已按示例功率阈值限功！）' : ''}</li>
            <li>模拟车速：<strong>${summary.speedKmh} km/h</strong></li>
            <li>故障位掩码：<code>0x${summary.faultMask.toString(16).toUpperCase().padStart(2, '0')}</code></li>
          </ul>
          <div class="terminal-out" style="min-height:auto;">0x201: ${escapeHtml(frame201Hex)}
0x202: ${escapeHtml(frame202Hex)}</div>
        </div>
      </div>
    </div>`;
  }

  if (stage.labType === 'dash_log_lab') {
    const f201 = simBus.state.latestFrames[0x201];
    const sigs = f201?.decoded?.signals || [];
    const getVal = (name) => sigs.find((x) => x.name === name)?.display || '—';
    const faultRaw = sigs.find((x) => x.name === 'FaultMask')?.raw ?? 0;
    const timedOut = Boolean(f201?.decoded?.timedOut);

    const logRows = simBus.state.logs
      .slice(0, 8)
      .map(
        (l) => `<tr>
          <td>${escapeHtml(l.timestamp)}</td>
          <td>${escapeHtml(l.action)}</td>
          <td><code>${escapeHtml(l.idHex)}</code> <code>${escapeHtml(l.hex)}</code></td>
          <td>${l.speedKmh} km/h</td>
          <td>${l.socPct}%</td>
          <td>${escapeHtml(l.vcuState)}</td>
          <td><code>${escapeHtml(l.faultMask)}</code>${l.timedOut ? ' [TIMEOUT]' : ''}</td>
        </tr>`
      )
      .join('');

    const gitSidecar = stage.gitSidecar;
    return `<div class="lab-box">
      <div class="lab-head">
        <h4>阶段 5 联调实验：方向盘仪表与数据日志（共用阶段 3~4 模拟 DBC）</h4>
        <span class="badge badge-rec">协议同源：${escapeHtml(SHARED_MOCK_DBC.name)}</span>
      </div>

      <div class="gauge-grid">
        <div class="gauge-card"><span class="gauge-val" id="dashSpeedVal">${escapeHtml(getVal('VehicleSpeed'))}</span><span class="gauge-lbl">仪表车速</span></div>
        <div class="gauge-card"><span class="gauge-val" id="dashSocVal">${escapeHtml(getVal('BatterySOC'))}</span><span class="gauge-lbl">电池 SOC</span></div>
        <div class="gauge-card"><span class="gauge-val" id="dashStateVal">${escapeHtml(getVal('VcuState'))}</span><span class="gauge-lbl">VCU 状态</span></div>
        <div class="gauge-card"><span class="gauge-val" style="color:${faultRaw || timedOut ? '#b91c1c' : '#15803d'};">${
          faultRaw || timedOut ? `告警 0x${faultRaw.toString(16).toUpperCase()}` : '正常'
        }</span><span class="gauge-lbl">故障弹窗</span></div>
      </div>

      <div class="lab-toolbar">
        <button type="button" id="btnDashInjectDrive" class="btn btn-teal btn-sm">推入一帧模拟行车</button>
        <button type="button" id="btnDashInjectFault" class="btn btn-danger-ghost btn-sm">推入一帧模拟故障</button>
        <button type="button" id="btnDashDownloadCsv" class="btn btn-outline btn-sm">下载仿真日志 (.csv)</button>
      </div>

      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>时间</th><th>动作</th><th>原始帧</th><th>车速</th><th>SOC</th><th>状态</th><th>故障</th></tr></thead>
          <tbody>${logRows}</tbody>
        </table>
      </div>

      <div class="resource-box" style="margin-top:10px;">
        <div class="resource-box-head">
          <strong>${escapeHtml(gitSidecar.title)}</strong>
          <span class="badge badge-failed">${escapeHtml(gitSidecar.statusLabel)}</span>
        </div>
        ${recommendationLine(videoRecommendation(gitSidecar.url))}
        ${renderBilibiliLink(gitSidecar.url, '打开 Git 教程', 'btn btn-outline btn-xs')}
        <ul class="muted-small" style="margin:6px 0 0;padding-left:18px;">
          ${gitSidecar.checklist.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}
        </ul>
      </div>
    </div>`;
  }

  return '';
}

function renderStageDetailPanel() {
  const shell = document.getElementById('workbenchShell');
  const homePane = document.getElementById('homeOverviewPane');
  const container = document.getElementById('stageDetailSection');

  shell?.classList.toggle('is-course-view', detailExpanded);
  homePane?.classList.toggle('hidden', detailExpanded);

  if (!detailExpanded) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');
  const stage = MAIN_STAGES.find((s) => s.id === progress.activeStageId) || MAIN_STAGES[0];
  const st = getStageStatusInfo(stage.id);
  const learned = progress.learnedStageIds.includes(stage.id);
  const quizSaved = progress.quizResults[stage.id];

  const primaryRes = stage.supportsLibSwitch
    ? stage.primaryByLib[progress.stm32Lib]
    : stage.primaryResource;
  const altList = stage.supportsLibSwitch
    ? stage.alternativesByLib[progress.stm32Lib]
    : stage.alternatives;

  const libSwitchHtml = stage.supportsLibSwitch
    ? `<div class="lib-toggle" role="group" aria-label="STM32 库二选一">
        <button type="button" class="${progress.stm32Lib === 'hal' ? 'active' : ''}" data-set-lib="hal">HAL 库主线</button>
        <button type="button" class="${progress.stm32Lib === 'stdlib' ? 'active' : ''}" data-set-lib="stdlib">标准库主线</button>
      </div>`
    : '';

  const renderQuestionInput = (q) => {
    if (q.type === 'multiple') {
      return q.options
        .map(
          (opt, oi) => `<label class="quiz-opt">
            <input type="checkbox" name="q_${escapeHtml(q.id)}" value="${oi}" />
            <span>${escapeHtml(opt)}</span>
          </label>`
        )
        .join('');
    }
    if (q.type === 'fill') {
      return `<div class="quiz-fill-wrap">
        <input type="text" class="quiz-fill-input" name="q_${escapeHtml(q.id)}" placeholder="${escapeHtml(q.placeholder || '请输入固定答案')}" autocomplete="off" />
      </div>`;
    }
    return q.options
      .map(
        (opt, oi) => `<label class="quiz-opt">
          <input type="radio" name="q_${escapeHtml(q.id)}" value="${oi}" />
          <span>${escapeHtml(opt)}</span>
        </label>`
      )
      .join('');
  };

  const quizHtml = `<div class="quiz-box" id="stageQuizBox">
    <h4>阶段自检（每阶段最多一次检查 · 离线本地判分 · 与「已学」分开记录）</h4>
    <p class="muted-small quiz-intro">支持单选、多选与固定答案题，共 ${stage.selfCheck.questions.length} 题。未交卷不显示对错与解析；交卷后可展开「答案解析」与「相关知识点」，重新答题时自动隐藏旧判分。</p>
    <form id="stageQuizForm">
      <p id="quizDraftStatus" class="muted-small quiz-draft-status" role="status"></p>
      ${stage.selfCheck.questions
        .map(
          (q, qi) => `<div class="quiz-q" data-qid="${escapeHtml(q.id)}">
            <div class="quiz-q-title">${qi + 1}. ${escapeHtml(q.prompt)}</div>
            ${renderQuestionInput(q)}
            <div class="quiz-feedback hidden" id="fb_${escapeHtml(q.id)}"></div>
          </div>`
        )
        .join('')}
      <div class="lab-toolbar" style="margin-top:10px;">
        <button type="submit" id="btnSubmitStageQuiz" class="btn btn-primary">提交本阶段离线自检</button>
        <button type="button" id="btnResetQuizAnswers" class="btn btn-outline btn-sm">重新答题</button>
        ${
          quizSaved
            ? `<span class="muted-small" id="lastQuizBadge">上次自检记录：${quizSaved.score}/${quizSaved.total}（${quizSaved.passed ? '已通过' : '未通过'}）</span>`
            : ''
        }
      </div>
      <div id="quizOverallSummary" class="quiz-summary hidden"></div>
    </form>
  </div>`;

  container.innerHTML = `<div class="course-topbar">
      <button type="button" id="btnBackOverview" class="btn btn-outline btn-sm">← 返回总览</button>
      <span class="muted-small">独立课程视图 · 浏览器后退可回首页，刷新仍保留本课</span>
    </div>
    <article class="stage-card">
    <div class="stage-card-head">
      <div>
        <span class="badge ${st.badgeClass}">${escapeHtml(st.text)}</span>
        <span class="badge">${escapeHtml(stage.difficulty)}</span>
        <h3>${escapeHtml(stage.title)}</h3>
      </div>
      <div class="stage-head-controls">
        ${libSwitchHtml}
        <button type="button" id="btnToggleStageLearned" class="btn ${learned ? 'btn-outline' : 'btn-teal'} btn-sm">
          ${learned ? '✓ 已标已学（点此撤销）' : '标记已学'}
        </button>
      </div>
    </div>

    <div class="meta-grid">
      <div class="meta-item"><strong>适合谁</strong>${escapeHtml(stage.suitableFor)}</div>
      <div class="meta-item"><strong>难度与已核视频时长</strong>${escapeHtml(stage.difficulty)} ｜ ${escapeHtml(stage.videoDuration)}</div>
      <div class="meta-item"><strong>先学什么</strong>${escapeHtml(stage.mustWatch)}</div>
      <div class="meta-item"><strong>用到再补</strong>${escapeHtml(stage.skipGuide)}<br><span class="muted-small">${escapeHtml(stage.learningEstimate)}</span></div>
      <div class="meta-item full"><strong>会什么就够</strong>${escapeHtml(stage.acceptance)}</div>
    </div>

    ${stage.order <= 2 ? `<p class="resource-meta motor-short-path"><strong>走电机方向：</strong>${escapeHtml(MOTOR_SHORT_PATH.replace('电机驱动方向：', ''))}</p>` : ''}
    ${renderResourceBlock(primaryRes, true)}

    <details class="alt-details">
      <summary>备选与补充资源（默认折叠，共 ${altList.length} 项）</summary>
      ${[...altList].sort((a, b) => {
        // Put resources that best fit the chosen route first; preserve graph and chapter IDs.
        const priority = (res) => res.url && videoRecommendation(res.url, res.id)?.[2] || (res.linkLabel ? 4 : 0);
        return priority(b) - priority(a);
      }).map((alt) => renderResourceBlock(alt, false)).join('')}
    </details>

    ${renderStageLabHtml(stage)}
    ${quizHtml}
  </article>`;

  bindStageEvents(stage);
}

function bindStageEvents(stage) {
  document.getElementById('btnBackOverview')?.addEventListener('click', navigateToOverview);

  document.querySelectorAll('[data-set-lib]').forEach((btn) => {
    btn.addEventListener('click', () => {
      progress.stm32Lib = btn.getAttribute('data-set-lib');
      progress = saveProgress(progress);
      renderAll();
      showToast(`已切换 STM32 主推为：${progress.stm32Lib === 'hal' ? 'HAL 库' : '标准库'}（二选一即可）。`, 'ok');
    });
  });

  document.getElementById('btnToggleStageLearned')?.addEventListener('click', () => {
    const set = new Set(progress.learnedStageIds);
    const wasLearned = set.has(stage.id);
    if (wasLearned) {
      set.delete(stage.id);
      showToast(`已撤销「${stage.shortName}」的已学标记。`);
    } else {
      set.add(stage.id);
      showToast(`已将「${stage.shortName}」标记为【已学 · 待自检】。`, 'ok');
    }
    progress.learnedStageIds = [...set];
    progress = saveProgress(progress);
    renderAll();
  });

  if (stage.labType === 'c_sandbox') {
    const editor = document.getElementById('cCodeEditor');
    editor?.addEventListener('input', () => { cCodeDraft = editor.value; });
    document.querySelectorAll('[data-c-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = C_PRESETS.find((p) => p.id === btn.getAttribute('data-c-preset'));
        if (preset) {
          cCodeDraft = preset.code;
          editor.value = cCodeDraft;
        }
      });
    });
    paintCOutput();
    document.getElementById('btnRunC')?.addEventListener('click', async () => {
      if (cRunning) return;
      const id = ++cRunId;
      const code = editor ? editor.value : cCodeDraft;
      cCodeDraft = code;
      cRunning = true;
      const showStatus = text => {
        if (id !== cRunId) return;
        cLastOutput.status = text;
        const el = document.getElementById('cRunStatus');
        if (el) el.textContent = text;
      };
      cLastOutput = {status:'准备静态编译器…',stdout:'',stderr:'',assetError:false};
      paintCOutput();
      let result;
      try {
        result = await cRunner.run(code, {
          onStatus(s) { showStatus(s.message || '编译中…'); },
          onProgress(pct) { if (Number.isFinite(pct)) showStatus('加载静态编译包 '+Math.round(pct)+'%…'); }
        });
      } catch (err) {
        result = {ok:false,exitCode:'error',stderr:err.message||'无法运行 C 沙箱。'};
      }
      if (id !== cRunId) return;
      cRunning = false;
      cLastOutput = {
        status: result.assetError
          ? '静态编译资源加载失败（不影响主线学课与自检）'
          : result.ok
          ? `运行成功（编译 ${result.compileTimeMs}ms，执行 ${result.runTimeMs}ms）`
          : `运行未成功（exitCode=${result.exitCode}）`,
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        assetError: Boolean(result.assetError)
      };
      paintCOutput();
    });
    document.getElementById('btnStopC')?.addEventListener('click', () => {
      if(!cRunning) return;
      cRunId++;
      cRunning = false;
      cRunner.abort('已手动停止 C 编译运行 Worker');
      cLastOutput = { status: '已手动中止', stdout: '', stderr: '', assetError: false };
      paintCOutput();
    });
  }

  if (stage.labType === 'stm32_checklist') {
    document.getElementById('stm32AdcSlider')?.addEventListener('input', (e) => {
      stm32AdcRaw = Number(e.target.value);
      renderStageDetailPanel();
    });
  }

  if (stage.labType === 'can_dbc_lab') {
    document.getElementById('btnCanPresetDash')?.addEventListener('click', () => {
      canLabState.selectedId = 0x201;
      canLabState.hexInput = formatHexBytes(encodeDashStatusFrame({ speedKmh: 45, socPct: 84, vcuStateCode: 3, faultMask: 0, aliveCounter: 12 }));
      canLabState.elapsedMs = 20;
      renderStageDetailPanel();
    });
    document.getElementById('btnCanPresetCmd')?.addEventListener('click', () => {
      canLabState.selectedId = 0x202;
      canLabState.hexInput = formatHexBytes(encodeDriveCmdFrame({ powerLimitKw: 78.0, torqueNm: 45.0, throttlePct: 35, brakeActive: false }));
      canLabState.elapsedMs = 10;
      renderStageDetailPanel();
    });
    document.getElementById('btnCanPresetFault')?.addEventListener('click', () => {
      canLabState.selectedId = 0x201;
      canLabState.hexInput = formatHexBytes(encodeDashStatusFrame({ speedKmh: 0, socPct: 81, vcuStateCode: 4, faultMask: 0b0101, aliveCounter: 99 }));
      canLabState.elapsedMs = 260;
      renderStageDetailPanel();
    });
    document.getElementById('canSelectId')?.addEventListener('change', (e) => { canLabState.selectedId = Number(e.target.value); renderStageDetailPanel(); });
    document.getElementById('canHexInput')?.addEventListener('change', (e) => { canLabState.hexInput = e.target.value; renderStageDetailPanel(); });
    document.getElementById('canEndianSelect')?.addEventListener('change', (e) => { canLabState.endianMode = e.target.value; renderStageDetailPanel(); });
    document.getElementById('canElapsedRange')?.addEventListener('input', (e) => { canLabState.elapsedMs = Number(e.target.value); renderStageDetailPanel(); });
  }

  if (stage.labType === 'vcu_sim_lab') {
    const s = simBus.state;
    document.getElementById('vcuApps1')?.addEventListener('input', (e) => { s.apps1 = Number(e.target.value); vcuActionNotice = `已调整 APPS1=${s.apps1}%。`; simBus.stepVcuSimulation('调节 APPS1'); renderStageDetailPanel(); });
    document.getElementById('vcuApps2')?.addEventListener('input', (e) => { s.apps2 = Number(e.target.value); vcuActionNotice = `已调整 APPS2=${s.apps2}%。`; simBus.stepVcuSimulation('调节 APPS2'); renderStageDetailPanel(); });
    document.getElementById('vcuPowerLimit')?.addEventListener('input', (e) => { s.powerLimitKw = Number(e.target.value); vcuActionNotice = `已调整示例功率阈值=${s.powerLimitKw} kW。`; simBus.stepVcuSimulation('调节示例限功阈值'); renderStageDetailPanel(); });
    document.getElementById('vcuBrakeCheck')?.addEventListener('change', (e) => { s.brake = e.target.checked; vcuActionNotice = s.brake ? '刹车已踩下。' : '刹车已松开。'; simBus.stepVcuSimulation(s.brake ? '踩下刹车' : '松开刹车'); renderStageDetailPanel(); });
    document.getElementById('vcuTimeoutCheck')?.addEventListener('change', (e) => { s.canTimeoutInjected = e.target.checked; vcuActionNotice = s.canTimeoutInjected ? '已注入 CAN 超时告警！' : '已解除 CAN 超时。'; simBus.stepVcuSimulation(s.canTimeoutInjected ? '注入 CAN 超时' : '解除 CAN 超时'); renderStageDetailPanel(); });
    document.getElementById('btnVcuSync35')?.addEventListener('click', () => { s.apps1 = 35; s.apps2 = 35; s.brake = false; vcuActionNotice = '已同步 35% 油门。'; simBus.stepVcuSimulation('同步踩 35%'); renderStageDetailPanel(); });
    document.getElementById('btnVcuSync85')?.addEventListener('click', () => { s.apps1 = 85; s.apps2 = 85; s.brake = false; vcuActionNotice = '已同步 85% 油门（可观察示例限功激活）。'; simBus.stepVcuSimulation('同步踩 85%'); renderStageDetailPanel(); });
    document.getElementById('btnVcuMismatch')?.addEventListener('click', () => { s.apps1 = 60; s.apps2 = 12; vcuActionNotice = '已模拟双踏板超差 > 10%，切入 FAULT_SHUTDOWN。'; simBus.stepVcuSimulation('注入双踏板超差示例'); renderStageDetailPanel(); });
    document.getElementById('btnVcuReset')?.addEventListener('click', () => { s.apps1 = 0; s.apps2 = 0; s.brake = false; s.canTimeoutInjected = false; s.rtdActive = false; vcuActionNotice = '已复位仿真台。'; simBus.stepVcuSimulation('复位仿真台'); renderStageDetailPanel(); });
    document.getElementById('btnVcuRtd')?.addEventListener('click', () => { const res = simBus.tryTriggerRtd(); vcuActionNotice = res.reason; simBus.stepVcuSimulation(res.ok ? '触发 RTD 成功' : '触发 RTD 被拦截'); renderStageDetailPanel(); });
  }

  if (stage.labType === 'dash_log_lab') {
    document.getElementById('btnDashInjectDrive')?.addEventListener('click', () => {
      const s = simBus.state;
      s.canTimeoutInjected = false; s.apps1 = 0; s.apps2 = 0; s.brake = true;
      simBus.tryTriggerRtd(); s.brake = false; s.apps1 = 55; s.apps2 = 55;
      simBus.stepVcuSimulation('仪表联调：正常行车帧'); renderStageDetailPanel();
    });
    document.getElementById('btnDashInjectFault')?.addEventListener('click', () => {
      const s = simBus.state; s.apps1 = 70; s.apps2 = 5;
      simBus.stepVcuSimulation('仪表联调：模拟双踏板超差故障'); renderStageDetailPanel();
    });
    document.getElementById('btnDashDownloadCsv')?.addEventListener('click', () => {
      const header = 'Time,Action,CAN_ID,HexPayload,Speed_kmh,SOC_pct,VCU_State,FaultMask,Torque_Nm\n';
      const body = simBus.state.logs.map((l) => `${l.timestamp},"${l.action}",${l.idHex},"${l.hex}",${l.speedKmh},${l.socPct},"${l.vcuState}",${l.faultMask},${l.torqueNm}`).join('\n');
      downloadTextFile(`fsec-sim-can-log-${todayStamp()}.csv`, '\uFEFF' + header + body, 'text/csv;charset=utf-8');
      showToast('已下载仿真 CAN 日志（.csv）。', 'ok');
    });
  }

  const quizForm = document.getElementById('stageQuizForm');
  const clearQuizGradingDisplay = () => {
    for (const q of stage.selfCheck.questions) {
      const fb = document.getElementById(`fb_${q.id}`);
      if (fb) {
        fb.className = 'quiz-feedback hidden';
        fb.innerHTML = '';
      }
    }
    const summaryEl = document.getElementById('quizOverallSummary');
    if (summaryEl) {
      summaryEl.className = 'quiz-summary hidden';
      summaryEl.textContent = '';
    }
  };

  const statusEl = document.getElementById('quizDraftStatus');
  const rows = [...quizForm.querySelectorAll('.quiz-q')];
  const draft = quizDrafts.get(stage.id) || new Map();
  for (const row of rows) {
    const saved = draft.get(row.dataset.qid);
    for (const el of row.querySelectorAll('input')) {
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = Array.isArray(saved) && saved.includes(el.value);
      else if (typeof saved === 'string') el.value = saved;
    }
  }
  function updateDraft(message = '') {
    const unanswered = [];
    rows.forEach((row,index) => {
      const text = row.querySelector('input[type=text]');
      const chosen = [...row.querySelectorAll('input:checked')].map(el=>el.value);
      const answered = text ? Boolean(text.value.trim()) : chosen.length > 0;
      if(!answered) unanswered.push(index+1);
      draft.set(row.dataset.qid,text ? text.value : chosen);
      row.querySelectorAll('.quiz-opt').forEach(el=>el.classList.toggle('selected',Boolean(el.querySelector('input:checked'))));
    });
    quizDrafts.set(stage.id,draft);
    statusEl.textContent = '已答 '+(rows.length-unanswered.length)+'/'+rows.length+' 题'+(message?' · '+message:'');
    return unanswered;
  }
  const onQuizChange = () => {clearQuizGradingDisplay();updateDraft();};
  updateDraft();
  quizForm.addEventListener('input',onQuizChange);
  quizForm.addEventListener('change',onQuizChange);

  document.getElementById('btnResetQuizAnswers')?.addEventListener('click', () => {
    quizForm.reset();
    clearQuizGradingDisplay();
    updateDraft();
    showToast('已清空本题区作答并隐藏旧判分，可重新答题。');
  });

  quizForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const missing = updateDraft();
    if (missing.length) {
      updateDraft('第 '+missing.join('、')+' 题还没答，选完或填完再交卷。');
      rows[missing[0]-1]?.querySelector('input')?.focus();
      return;
    }
    const qs = stage.selfCheck.questions;
    let score = 0;
    const wrongItems = [];

    for (const q of qs) {
      const fb = document.getElementById(`fb_${q.id}`);
      let isCorrect = false;

      if (q.type === 'multiple') {
        const selected = [...document.querySelectorAll(`input[name="q_${q.id}"]:checked`)]
          .map((el) => Number(el.value))
          .sort((a, b) => a - b);
        const expected = [...(q.answerIndices || [])].sort((a, b) => a - b);
        isCorrect = selected.length === expected.length && selected.every((v, idx) => v === expected[idx]);
      } else if (q.type === 'fill') {
        const inputEl = document.querySelector(`input[name="q_${q.id}"]`);
        const normVal = String(inputEl?.value || '').trim().toLowerCase();
        const accepted = (q.acceptedAnswers || []).map((a) => String(a).trim().toLowerCase());
        isCorrect = normVal !== '' && accepted.includes(normVal);
      } else {
        const checked = document.querySelector(`input[name="q_${q.id}"]:checked`);
        const chosen = checked ? Number(checked.value) : -1;
        isCorrect = chosen === q.answerIndex;
      }

      if (isCorrect) {
        score += 1;
        fb.className = 'quiz-feedback right';
      } else {
        fb.className = 'quiz-feedback wrong';
        wrongItems.push({ prompt: q.prompt, hint: q.knowledgePoint });
      }

      fb.innerHTML = `<div class="quiz-verdict">${isCorrect ? '✓ 回答正确' : '✗ 回答错误'}</div>
        <details class="quiz-details quiz-exp-details">
          <summary>答案解析（点击展开）</summary>
          <div class="quiz-details-body">
            <p><strong>为什么对：</strong>${escapeHtml(q.whyCorrect)}</p>
            <p><strong>常见错因：</strong>${escapeHtml(q.commonMistake)}</p>
          </div>
        </details>
        <details class="quiz-details quiz-kp-details">
          <summary>相关知识点（点击展开）</summary>
          <div class="quiz-details-body">
            <p>${escapeHtml(q.knowledgePoint)}</p>
          </div>
        </details>`;
      fb.classList.remove('hidden');
    }

    const passed = score >= stage.selfCheck.passScore;
    progress.quizResults[stage.id] = {
      passed,
      score,
      total: qs.length,
      wrongItems,
      submittedAt: new Date().toISOString()
    };

    const passedSet = new Set(progress.passedStageIds);
    if (passed) passedSet.add(stage.id);
    else passedSet.delete(stage.id);
    progress.passedStageIds = [...passedSet];
    progress = saveProgress(progress);

    renderRailsAndTaskStrip();
    renderFolderGrid();

    const summaryEl = document.getElementById('quizOverallSummary');
    summaryEl.className = `quiz-summary ${passed ? 'pass' : 'fail'}`;
    summaryEl.textContent = passed
      ? `自检通过（${score}/${qs.length}）！明确下一步：${stage.selfCheck.nextOnPass}`
      : `本次得分 ${score}/${qs.length}（暂未通过）。可点开上方「答案解析 / 相关知识点」复盘；下一步：${stage.selfCheck.nextOnFail}`;
    summaryEl.classList.remove('hidden');

    showToast(passed ? `「${stage.shortName}」离线自检通过！` : `「${stage.shortName}」有错题，可展开解析复盘后重答。`, passed ? 'ok' : 'info');
  });
}

function renderElectives() {
  const container = document.getElementById('electivesContent');
  container.innerHTML = ELECTIVES.map(
    (grp) => `<div class="elec-group">
      <h4>${escapeHtml(grp.category)}</h4>
      <p class="muted-small" style="margin:0 0 6px;">${escapeHtml(grp.timingHint)}</p>
      ${grp.items
        .map(
          (item) => `<div class="elec-item">
            <strong>${escapeHtml(item.title)}</strong> <span class="muted-small">（${escapeHtml(item.author)}）</span><br>
            ${[item.url, item.altUrl].filter(Boolean).map((url, i) => `<div style="margin-top:4px;">
              ${recommendationLine(videoRecommendation(url))}
              <p class="resource-meta">${escapeHtml(ELECTIVE_CHECKPOINTS[url.match(/BV[0-9A-Za-z]+/)?.[0]] || '')}</p>
              ${renderBilibiliLink(url, i ? '打开第二套参考课' : '打开 B 站参考课', 'btn btn-outline btn-xs')}
            </div>`).join('')}
          </div>`
        )
        .join('')}
    </div>`
  ).join('');
}

function renderAll() {
  queueMicrotask(setBilibiliLinkTargets);
  renderRailsAndTaskStrip();
  renderFolderGrid();
  renderStageDetailPanel();
}

function syncResponsiveRailPlacement() {
  const isMobile = window.matchMedia('(max-width: 960px)').matches;
  const railContent = document.getElementById('leftRailContent');
  const desktopSlot = document.getElementById('desktopLeftRail');
  const mobileSlot = document.getElementById('mobileRailSlot');
  if (!railContent || !desktopSlot || !mobileSlot) return;

  if (isMobile && railContent.parentElement !== mobileSlot) {
    mobileSlot.appendChild(railContent);
  } else if (!isMobile && railContent.parentElement !== desktopSlot) {
    desktopSlot.appendChild(railContent);
  }
}

function handleExportMarkdown() {
  const md = buildShortReportMarkdown(progress);
  downloadTextFile(`FSEC学习短报告-${todayStamp()}.md`, md, 'text/markdown;charset=utf-8');
  showToast('已生成精简学习短报告（.md），请直接发送给带教者。', 'ok');
}

function handleExportJson() {
  const json = buildBackupJsonString(progress);
  downloadTextFile(`fsec-static-backup-${todayStamp()}.json`, json, 'application/json;charset=utf-8');
  showToast('已导出当前浏览器进度备份（.json）。', 'ok');
}

function handleImportJsonFile(fileInput) {
  const file = fileInput.files?.[0];
  fileInput.value = '';
  if (!file) return;

  const reader = new FileReader();
  reader.onload = () => {
    try {
      const restored = parseAndValidateBackupJson(String(reader.result || ''));
      progress = saveProgress(restored);
      renderAll();
      showToast('已从 JSON 备份恢复学习进度！', 'ok');
    } catch (err) {
      showToast(err.message || '导入失败：文件格式不合法，已保留原有进度。', 'error');
    }
  };
  reader.onerror = () => {
    showToast('读取文件失败，已保留原有进度。', 'error');
  };
  reader.readAsText(file, 'utf-8');
}

function initGlobalControls() {
  document.getElementById('btnCloseToast').addEventListener('click', hideToast);

  document.getElementById('btnContinueStudy').addEventListener('click', () => {
    openStageDetail(progress.activeStageId || getRecommendedStartStage(progress.entryLevel), true);
  });

  document.getElementById('btnOverviewFolders').addEventListener('click', () => {
    const mobileDrawer = document.getElementById('mobileNavDrawer');
    if (mobileDrawer) mobileDrawer.open = false;
    navigateToOverview();
  });

  window.addEventListener('popstate', () => syncViewFromLocation(true));
  window.addEventListener('hashchange', () => syncViewFromLocation(true));

  document.querySelectorAll('[data-jump-lab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mobileDrawer = document.getElementById('mobileNavDrawer');
      if (mobileDrawer) mobileDrawer.open = false;
      openStageDetail(btn.getAttribute('data-jump-lab'), true);
    });
  });

  document.getElementById('btnExportMd').addEventListener('click', handleExportMarkdown);
  document.getElementById('btnExportJson').addEventListener('click', handleExportJson);
  document.getElementById('fileImportBackup').addEventListener('change', (e) => handleImportJsonFile(e.target));

  document.getElementById('btnResetProgress').addEventListener('click', () => {
    quizDrafts.clear();
    progress = saveProgress(createDefaultProgress(progress.entryLevel));
    navigateToOverview();
    showToast('已清空本浏览器内的进度记录。');
  });

  document.getElementById('btnSaveStuckNote').addEventListener('click', () => {
    progress.stuckNote = document.getElementById('stuckNoteInput').value.trim();
    progress = saveProgress(progress);
    showToast('已保存当前卡点备忘，导出短报告时会自动带上。', 'ok');
  });

  window.addEventListener('resize', () => { syncResponsiveRailPlacement(); setBilibiliLinkTargets(); });
  syncResponsiveRailPlacement();
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-copy-bilibili]');
  if (!button) return;
  const copy = button.closest('details');
  const field = copy.querySelector('input');
  const status = copy.querySelector('[role="status"]');
  try {
    await navigator.clipboard.writeText(field.value);
    status.textContent = '已复制，可粘贴到系统浏览器。';
  } catch {
    field.focus();
    field.select();
    status.textContent = '请长按网址复制，再到系统浏览器打开。';
  }
});

syncViewFromLocation(false);
initGlobalControls();
renderElectives();
renderAll();
