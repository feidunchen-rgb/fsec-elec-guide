// 「我的任务」公开版：仅输入完整姓名进行本地精确摘要查表，不涉及口令或身份验证。
// 严格隔离：不修改或读写原有课程、测验、学习进度、浏览器持久化存储或网址参数。

const BUNDLE_URL = './tasks-public.json';
const ACCEPTANCE_LOCATION = '新工科（10A下面）103';
const enc = new TextEncoder();

let publicBundleCache = null;
let activeCard = null;
let lastTriggerEl = null;

function normalizeName(s) {
  return String(s || '').trim().replace(/\s+/g, '');
}

function isSafeExternalUrl(url) {
  return typeof url === 'string' && /^https:\/\//i.test(url.trim());
}

function isSafeHwRefUrl(url) {
  return typeof url === 'string' && /^\.\/hw-refs\/hw-ref-[a-z0-9-]+\.html$/i.test(url.trim());
}

// 紧凑纯 JS SHA-256 兜底（防止非 HTTPS 局域网本地预览下缺少 subtle 时无法查表）
function sha256FallbackHex(bytes) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes, 0);
  buf[bytes.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i += 1) W[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H, (v) => v.toString(16).padStart(8, '0')).join('');
}

async function computeNameDigest(name, domain) {
  const bytes = enc.encode(`${domain}\n${normalizeName(name)}`);
  if (window.crypto?.subtle) {
    const hashBuf = await window.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hashBuf), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256FallbackHex(bytes);
}

async function loadPublicBundle() {
  if (publicBundleCache) {
    return publicBundleCache;
  }
  const resp = await fetch(BUNDLE_URL, { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error(`HTTP_${resp.status}`);
  }
  const json = await resp.json();
  if (!json || !json.templates || !json.lookup || !json.hashDomain) {
    throw new Error('INVALID_BUNDLE');
  }
  publicBundleCache = json;
  return json;
}

async function lookupPublicTask(name, bundle) {
  const norm = normalizeName(name);
  if (!norm) return { status: 'empty' };
  const digest = await computeNameDigest(norm, bundle.hashDomain);
  const matches = bundle.lookup[digest];
  if (!Array.isArray(matches) || matches.length === 0) {
    return { status: 'not_found' };
  }
  if (matches.length > 1) {
    return { status: 'ambiguous' };
  }
  const tpl = bundle.templates[matches[0]];
  if (!tpl) {
    return { status: 'not_found' };
  }
  return { status: 'ok', card: tpl };
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function renderList(items) {
  const ul = el('ul', 'my-task-list');
  const list = Array.isArray(items) && items.length > 0 ? items : ['待确认'];
  for (const item of list) {
    ul.appendChild(el('li', '', item));
  }
  return ul;
}

function renderSubListBlock(label, items) {
  const box = el('div', 'my-task-subblock');
  box.appendChild(el('div', 'my-task-subblock-title', label));
  box.appendChild(renderList(items));
  return box;
}

function renderRefBlock(label, refs, notePrefix) {
  const box = el('div', 'my-task-subblock');
  box.appendChild(el('div', 'my-task-subblock-title', label));
  const wrap = el('div', 'my-task-ref-list');
  const list = Array.isArray(refs) && refs.length > 0 ? refs : [];
  if (list.length === 0) {
    wrap.appendChild(el('p', 'my-task-ref-note', '待确认'));
  } else {
    for (const ref of list) {
      const item = el('div', 'my-task-ref-item');
      if (isSafeExternalUrl(ref.url)) {
        const a = el('a', 'my-task-ref-link', ref.title || ref.url);
        a.href = ref.url.trim();
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        item.appendChild(a);
      } else {
        item.appendChild(el('p', 'my-task-ref-note', ref.title || '待确认'));
      }
      const desc = ref.partToRef || ref.segment || '待确认';
      item.appendChild(el('p', 'my-task-ref-note', `${notePrefix}${desc}`));
      wrap.appendChild(item);
    }
  }
  box.appendChild(wrap);
  return box;
}

function taskChecklistMarkdown(card) {
  const plain = (value, fallback = '待确认') => {
    const s = typeof value === 'string' ? value.trim().replace(/[\r\n]+/g, ' ') : '';
    return s ? s.replace(/[\\\x60*_[\]<>#]/g, c => '\\' + c) : fallback;
  };
  const out = [
    '# ' + plain(card.taskName, '任务清单'), '',
    '- 难度：' + plain(card.difficulty),
    '- 截止时间（北京时间）：' + plain(card.deadline),
    '- 预估用时：' + plain(card.estimatedTime),
    '- 材料成本：' + plain(card.materialCost),
  ];
  const addList = (heading, items, prefix) => {
    out.push('', heading, '');
    const clean = Array.isArray(items) ? items.filter(s => typeof s === 'string' && s.trim()) : [];
    out.push(...(clean.length ? clean.map(s => prefix + plain(s)) : ['- 待确认']));
  };
  addList('## 做什么', card.whatToDo, '- [ ] ');
  if (card.necessaryKnowledge?.length) addList('### 必要知识点', card.necessaryKnowledge, '- ');
  if (card.learnOnDemand?.length) addList('### 用到再补', card.learnOnDemand, '- ');
  if (card.selfTestScenarios?.length) addList('### 自测情形', card.selfTestScenarios, '- [ ] ');
  if (card.safetyNote) out.push('', '> ' + plain(card.safetyNote));
  out.push('', '## 参考资料', '');
  const hw = card.hwRefDoc;
  if (hw && isSafeHwRefUrl(hw.url)) {
    const url = new URL(hw.url.trim(), document.baseURI);
    if (url.protocol === 'https:' || url.protocol === 'http:') {
      out.push('- ' + plain(hw.title, '硬件参考') + '：<' + url.href + '>');
      if (hw.scopeNote) out.push('  - ' + plain(hw.scopeNote));
    }
  }
  for (const [heading, refs] of [['开源项目 / 公开文档', card.openSourceRefs], ['建议视频', card.videoRefs]]) {
    out.push('', '### ' + heading);
    for (const ref of (Array.isArray(refs) ? refs : [])) {
      if (!ref || typeof ref !== 'object') continue;
      let line = '- ' + plain(ref.title);
      if (isSafeExternalUrl(ref.url)) {
        try { line += '：<' + new URL(ref.url.trim()).href + '>'; } catch {}
      }
      if (ref.partToRef || ref.segment) line += '（' + plain(ref.partToRef || ref.segment) + '）';
      out.push(line);
    }
    if (!Array.isArray(refs) || !refs.length) out.push('- 待确认');
  }
  addList('## 怎样算通过', card.acceptance, '- [ ] ');
  if (Array.isArray(card.acceptance) && card.acceptance.length) out.push('- 验收地点：' + ACCEPTANCE_LOCATION);
  const checklist = card.submissionChecklist;
  out.push('', '## 做完交什么', '', '- 提交地点 / 方式：' + plain(checklist?.submitLocation));
  const items = Array.isArray(checklist?.items) ? checklist.items : [];
  if (!items.length) out.push('- 待确认');
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    out.push('- [ ] ' + plain(item.stage, '交付阶段待确认') + '：' + plain(item.files));
    out.push('  - 至少证明：' + plain(item.proves));
  }
  return out.join('\n') + '\n';
}

function downloadTaskChecklist(card) {
  const blob = new Blob([taskChecklistMarkdown(card)], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = el('a', '');
  link.href = url;
  link.download = 'V2-任务清单.md';
  document.body.appendChild(link);
  try { link.click(); } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

function buildCardElement(card, onExitAndClear) {
  const wrap = el('article', 'my-task-card');
  wrap.setAttribute('aria-label', '公开任务卡');

  // 头部：任务名
  const banner = el('div', 'my-task-card-banner');
  banner.appendChild(el('span', 'my-task-recipient-tag', '公开教学任务卡'));
  banner.appendChild(el('h3', 'my-task-card-title', card.taskName || '待确认'));
  wrap.appendChild(banner);

  // 4 项关键元信息：难度、截止时间（北京时间）、预估用时、材料成本
  const metaGrid = el('div', 'my-task-meta-grid');
  const metaPairs = [
    ['难度', card.difficulty || '待确认'],
    ['截止时间（北京时间）', card.deadline || '待确认'],
    ['预估用时', card.estimatedTime || '待确认'],
    ['材料成本', card.materialCost || '待确认'],
  ];
  for (const [k, v] of metaPairs) {
    const item = el('div', 'my-task-meta-item');
    item.appendChild(el('span', 'my-task-meta-label', k));
    item.appendChild(el('span', 'my-task-meta-value', v));
    metaGrid.appendChild(item);
  }
  wrap.appendChild(metaGrid);

  // 严格按 4 大板块展示：做什么 / 参考资料 / 怎样算通过 / 做完交什么
  const sections = el('div', 'my-task-card-sections');

  // 1. 做什么
  const doSec = el('section', 'my-task-section');
  doSec.appendChild(el('h4', '', '做什么'));
  doSec.appendChild(renderList(card.whatToDo));
  if (Array.isArray(card.necessaryKnowledge) && card.necessaryKnowledge.length > 0) {
    doSec.appendChild(renderSubListBlock('必要知识点', card.necessaryKnowledge));
  }
  if (Array.isArray(card.learnOnDemand) && card.learnOnDemand.length > 0) {
    doSec.appendChild(renderSubListBlock('用到再补什么', card.learnOnDemand));
  }
  if (Array.isArray(card.selfTestScenarios) && card.selfTestScenarios.length > 0) {
    doSec.appendChild(renderSubListBlock('自测应覆盖的情形（不给出答案或预期数值）', card.selfTestScenarios));
  }
  doSec.appendChild(el('div', 'my-task-safety-box', card.safetyNote || '仅限离线/桌面教学验证，不上实车高压。'));
  sections.appendChild(doSec);

  // 2. 参考资料（硬件参考独立阅读 + 开源工程 + 建议视频）
  const refSec = el('section', 'my-task-section');
  refSec.appendChild(el('h4', '', '参考资料'));
  const refGroup = el('div', 'my-task-ref-group');
  if (card.hwRefDoc && card.hwRefDoc.url) {
    const hwBox = el('div', 'my-task-hwref-box');
    hwBox.appendChild(el('p', 'my-task-hwref-title', card.hwRefDoc.title || '硬件参考（独立阅读页）'));
    hwBox.appendChild(el('p', 'my-task-ref-note', `适用范围：${card.hwRefDoc.scopeNote || '请对照本人任务查看对应章节。'}`));
    if (isSafeHwRefUrl(card.hwRefDoc.url)) {
      const a = el('a', 'my-task-hwref-btn', '打开「硬件参考」文档（新标签页） ↗');
      a.href = card.hwRefDoc.url.trim();
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      hwBox.appendChild(a);
    }
    refGroup.appendChild(hwBox);
  }
  refGroup.appendChild(renderRefBlock('参考开源项目 / 公开文档', card.openSourceRefs, '参考部分：'));
  refGroup.appendChild(renderRefBlock('建议看哪段视频', card.videoRefs, '观看建议：'));
  refSec.appendChild(refGroup);
  sections.appendChild(refSec);

  // 3. 怎样算通过
  const accSec = el('section', 'my-task-section');
  accSec.appendChild(el('h4', '', '怎样算通过'));
  if (Array.isArray(card.acceptance) && card.acceptance.length) {
    accSec.appendChild(el('p', 'my-task-submit-loc', `验收地点：${ACCEPTANCE_LOCATION}`));
  }
  accSec.appendChild(renderList(card.acceptance));
  sections.appendChild(accSec);

  // 4. 做完交什么
  const subSec = el('section', 'my-task-section my-task-submit-section');
  subSec.appendChild(el('h4', '', '做完交什么'));
  const checklist = card.submissionChecklist;
  subSec.appendChild(
    el('p', 'my-task-submit-loc', `提交地点 / 方式：${(checklist && checklist.submitLocation) || '待确认'}`)
  );
  const items = checklist && Array.isArray(checklist.items) ? checklist.items : [];
  if (items.length === 0) {
    subSec.appendChild(el('p', 'my-task-ref-note', '待确认'));
  } else {
    const subWrap = el('div', 'my-task-submit-list');
    for (const item of items) {
      const row = el('div', 'my-task-submit-item');
      row.appendChild(el('div', 'my-task-submit-stage', item.stage || '交付阶段待确认'));
      const pFiles = el('p', 'my-task-submit-line');
      pFiles.appendChild(el('strong', '', '需交文件：'));
      pFiles.appendChild(document.createTextNode(item.files || '待确认'));
      row.appendChild(pFiles);
      const pProves = el('p', 'my-task-submit-line');
      pProves.appendChild(el('strong', '', '至少证明：'));
      pProves.appendChild(document.createTextNode(item.proves || '待确认'));
      row.appendChild(pProves);
      subWrap.appendChild(row);
    }
    subSec.appendChild(subWrap);
  }
  sections.appendChild(subSec);

  wrap.appendChild(sections);

  const footer = el('div', 'my-task-card-footer');
  footer.appendChild(el('span', 'my-task-footer-hint', '仅在当前页面临时展示；关闭、退出或刷新即清空，不写入网址或浏览器存储。'));
  const exportBtn = el('button', 'my-task-clear-btn', '导出任务清单（.md）');
  exportBtn.type = 'button';
  exportBtn.id = 'btnExportCurrentTask';
  exportBtn.addEventListener('click', () => downloadTaskChecklist(card));
  footer.appendChild(exportBtn);
  const exitBtn = el('button', 'my-task-clear-btn', '退出并清空');
  exitBtn.type = 'button';
  exitBtn.id = 'btnExitAndClearTaskCard';
  exitBtn.addEventListener('click', onExitAndClear);
  footer.appendChild(exitBtn);
  wrap.appendChild(footer);

  return wrap;
}

function initMyTaskFeature() {
  const mountRoot = document.getElementById('myTaskModalRoot');
  if (!mountRoot) return;

  const backdrop = el('div', 'my-task-backdrop hidden');
  backdrop.id = 'myTaskBackdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-labelledby', 'myTaskDialogTitle');

  const dialog = el('div', 'my-task-dialog');

  const head = el('div', 'my-task-dialog-head');
  const titleWrap = el('div', 'my-task-dialog-title-wrap');
  const h2 = el('h2', 'my-task-dialog-title', '我的任务');
  h2.id = 'myTaskDialogTitle';
  titleWrap.appendChild(h2);
  titleWrap.appendChild(el('p', 'my-task-dialog-sub', '输入本人完整姓名，查看对应公开教学任务卡'));
  head.appendChild(titleWrap);

  const closeBtn = el('button', 'my-task-close-btn', '退出并清空');
  closeBtn.type = 'button';
  closeBtn.id = 'btnCloseMyTaskModal';
  head.appendChild(closeBtn);
  dialog.appendChild(head);

  const body = el('div', 'my-task-dialog-body');
  body.appendChild(
    el(
      'div',
      'my-task-privacy-note',
      '公开查询说明：本页任务卡为公开教学任务，输入本人完整姓名即可在本地浏览器查表查看（仅减少明文暴露，不作为身份验证）。姓名不保存、不写入网址或日志、不上传、不做自动联想；仅精确匹配，遇重名不会自动猜测。'
    )
  );

  const form = el('form', 'my-task-form');
  form.id = 'myTaskLookupForm';
  form.setAttribute('autocomplete', 'off');

  const nameField = el('div', 'my-task-field');
  const nameLabel = el('label', '', '完整姓名');
  nameLabel.setAttribute('for', 'myTaskNameInput');
  const nameInput = el('input', '');
  nameInput.id = 'myTaskNameInput';
  nameInput.name = 'lookup_name_temp';
  nameInput.type = 'text';
  nameInput.placeholder = '输入本人完整姓名（精确匹配）';
  nameInput.autocomplete = 'off';
  nameInput.setAttribute('autocorrect', 'off');
  nameInput.setAttribute('autocapitalize', 'off');
  nameInput.setAttribute('aria-autocomplete', 'none');
  nameInput.spellcheck = false;
  nameInput.required = true;
  nameField.appendChild(nameLabel);
  nameField.appendChild(nameInput);

  const formActions = el('div', 'my-task-form-actions');
  const submitBtn = el('button', 'my-task-submit-btn', '查询任务');
  submitBtn.type = 'submit';
  submitBtn.id = 'btnLookupMyTask';
  const clearBtn = el('button', 'my-task-clear-btn', '清空');
  clearBtn.type = 'button';
  clearBtn.id = 'btnClearMyTaskInputs';
  formActions.appendChild(submitBtn);
  formActions.appendChild(clearBtn);

  form.appendChild(nameField);
  form.appendChild(formActions);
  body.appendChild(form);

  const statusBox = el('div', 'my-task-status hidden');
  statusBox.id = 'myTaskStatusBox';
  statusBox.setAttribute('role', 'status');
  statusBox.setAttribute('aria-live', 'polite');
  body.appendChild(statusBox);

  const cardSlot = el('div', '');
  cardSlot.id = 'myTaskCardSlot';
  body.appendChild(cardSlot);

  dialog.appendChild(body);
  backdrop.appendChild(dialog);
  mountRoot.appendChild(backdrop);

  function setStatus(kind, msg) {
    if (!msg) {
      statusBox.textContent = '';
      statusBox.className = 'my-task-status hidden';
      return;
    }
    statusBox.textContent = msg;
    statusBox.className = `my-task-status ${kind === 'warn' ? 'is-warn' : 'is-error'}`;
  }

  let lookupSequence = 0;

  function clearState({ clearName = true, closeModal = false } = {}) {
    lookupSequence += 1;
    submitBtn.disabled = false;
    submitBtn.textContent = '查询任务';
    activeCard = null;
    cardSlot.replaceChildren();
    if (clearName) {
      nameInput.value = '';
    }
    setStatus('', '');
    if (closeModal) {
      backdrop.classList.add('hidden');
      if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
        lastTriggerEl.focus();
      }
      lastTriggerEl = null;
    }
  }

  function openModal(triggerEl) {
    lastTriggerEl = triggerEl || document.activeElement;
    clearState({ clearName: true, closeModal: false });
    backdrop.classList.remove('hidden');
    window.setTimeout(() => nameInput.focus(), 30);
  }

  function exitAndCloseModal() {
    clearState({ clearName: true, closeModal: true });
  }

  document.querySelectorAll('[data-open-my-task]').forEach((btn) => {
    btn.addEventListener('click', () => openModal(btn));
  });

  closeBtn.addEventListener('click', exitAndCloseModal);
  clearBtn.addEventListener('click', () => clearState({ clearName: true, closeModal: false }));

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) {
      exitAndCloseModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !backdrop.classList.contains('hidden')) {
      exitAndCloseModal();
    }
  });

  window.addEventListener('pagehide', () => clearState({ clearName: true, closeModal: true }));
  window.addEventListener('beforeunload', () => clearState({ clearName: true, closeModal: true }));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const lookupId = ++lookupSequence;
    submitBtn.disabled = false;
    submitBtn.textContent = '查询任务';
    const rawName = nameInput.value;
    nameInput.value = '';
    activeCard = null;
    cardSlot.replaceChildren();

    if (!normalizeName(rawName)) {
      setStatus('error', '请输入本人完整姓名。');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = '查询中…';
    setStatus('', '');

    try {
      const bundle = await loadPublicBundle();
      if (lookupId !== lookupSequence) return;
      const result = await lookupPublicTask(rawName, bundle);
      if (lookupId !== lookupSequence) return;
      if (result.status === 'ambiguous') {
        setStatus('warn', '检测到重名记录，系统不会自动猜测或展示他人任务，请联系带教单独核对本人任务。');
        return;
      }
      if (result.status !== 'ok' || !result.card) {
        setStatus('error', '未查到对应任务，请核对是否输入本人完整姓名；如仍有疑问请联系带教确认。');
        return;
      }
      activeCard = result.card;
      const cardEl = buildCardElement(activeCard, exitAndCloseModal);
      cardSlot.appendChild(cardEl);
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch {
      if (lookupId !== lookupSequence) return;
      activeCard = null;
      cardSlot.replaceChildren();
      setStatus('error', '读取任务数据失败，请刷新页面或检查本地服务后重试。');
    } finally {
      if (lookupId === lookupSequence) {
        submitBtn.disabled = false;
        submitBtn.textContent = '查询任务';
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initMyTaskFeature);
} else {
  initMyTaskFeature();
}
