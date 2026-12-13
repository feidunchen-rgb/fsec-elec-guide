import { ENTRY_LEVELS, MAIN_STAGES } from './curriculum.js';

export const STORAGE_KEY = 'fsec_v2_static_progress_v1';

const VALID_ENTRY_IDS = new Set(ENTRY_LEVELS.map((e) => e.id));
const VALID_STAGE_IDS = new Set(MAIN_STAGES.map((s) => s.id));
const VALID_LIBS = new Set(['hal', 'stdlib']);

export function getRecommendedStartStage(entryLevel) {
  const found = ENTRY_LEVELS.find((e) => e.id === entryLevel);
  return found ? found.recommendedStageId : MAIN_STAGES[0].id;
}

export function createDefaultProgress(entryLevel = 'zero') {
  const level = VALID_ENTRY_IDS.has(entryLevel) ? entryLevel : 'zero';
  return {
    entryLevel: level,
    activeStageId: getRecommendedStartStage(level),
    stm32Lib: 'hal',
    learnedStageIds: [],
    passedStageIds: [],
    quizResults: {},
    stuckNote: '',
    updatedAt: new Date().toISOString()
  };
}

export function normalizeProgress(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('进度对象结构无效');
  }

  const entryLevel = VALID_ENTRY_IDS.has(raw.entryLevel) ? raw.entryLevel : 'zero';
  const activeStageId = VALID_STAGE_IDS.has(raw.activeStageId)
    ? raw.activeStageId
    : getRecommendedStartStage(entryLevel);
  const stm32Lib = VALID_LIBS.has(raw.stm32Lib) ? raw.stm32Lib : 'hal';

  const learnedStageIds = Array.isArray(raw.learnedStageIds)
    ? [...new Set(raw.learnedStageIds.filter((id) => VALID_STAGE_IDS.has(id)))]
    : [];
  const passedStageIds = Array.isArray(raw.passedStageIds)
    ? [...new Set(raw.passedStageIds.filter((id) => VALID_STAGE_IDS.has(id)))]
    : [];

  const quizResults = {};
  if (raw.quizResults && typeof raw.quizResults === 'object' && !Array.isArray(raw.quizResults)) {
    for (const [sid, val] of Object.entries(raw.quizResults)) {
      if (!VALID_STAGE_IDS.has(sid) || !val || typeof val !== 'object') continue;
      quizResults[sid] = {
        passed: Boolean(val.passed),
        score: Number.isFinite(Number(val.score)) ? Number(val.score) : 0,
        total: Number.isFinite(Number(val.total)) ? Number(val.total) : 3,
        wrongItems: Array.isArray(val.wrongItems)
          ? val.wrongItems
              .filter((w) => w && typeof w.hint === 'string')
              .slice(0, 5)
              .map((w) => ({
                prompt: typeof w.prompt === 'string' ? w.prompt.slice(0, 120) : '',
                hint: w.hint.slice(0, 180)
              }))
          : [],
        submittedAt: typeof val.submittedAt === 'string' ? val.submittedAt : ''
      };
    }
  }

  return {
    entryLevel,
    activeStageId,
    stm32Lib,
    learnedStageIds,
    passedStageIds,
    quizResults,
    stuckNote: typeof raw.stuckNote === 'string' ? raw.stuckNote.slice(0, 300) : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString()
  };
}

export function loadProgress() {
  try {
    const rawText = window.localStorage.getItem(STORAGE_KEY);
    if (!rawText) return createDefaultProgress('zero');
    const parsed = JSON.parse(rawText);
    return normalizeProgress(parsed);
  } catch {
    return createDefaultProgress('zero');
  }
}

export function saveProgress(progress) {
  const clean = normalizeProgress({ ...progress, updatedAt: new Date().toISOString() });
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

export function buildBackupJsonString(progress) {
  const payload = {
    schema: 'fsec-static-progress-v2',
    version: 1,
    exportedAt: new Date().toISOString(),
    progress: normalizeProgress(progress)
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 严格校验导入的 JSON；任何格式或字段损坏均抛出错误，绝不覆盖旧进度。
 */
export function parseAndValidateBackupJson(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    throw new Error('文件内容为空，无法恢复。已保留当前进度。');
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('JSON 语法损坏，无法解析备份文件。已保留当前进度。');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('备份文件根节点必须是 JSON 对象。已保留当前进度。');
  }

  let candidate = parsed;
  if ('schema' in parsed || 'progress' in parsed) {
    if (parsed.schema !== 'fsec-static-progress-v2' || !parsed.progress || typeof parsed.progress !== 'object') {
      throw new Error('备份文件标识不匹配（非 FSEC 静态学习站备份）。已保留当前进度。');
    }
    candidate = parsed.progress;
  }

  if (!Array.isArray(candidate.learnedStageIds) || !Array.isArray(candidate.passedStageIds)) {
    throw new Error('备份文件缺少必要的进度列表字段（learnedStageIds / passedStageIds）。已保留当前进度。');
  }
  if (!VALID_ENTRY_IDS.has(candidate.entryLevel)) {
    throw new Error('备份文件中的入口起点字段无效。已保留当前进度。');
  }

  return normalizeProgress(candidate);
}

export function computeNextRecommendation(progress) {
  const passedSet = new Set(progress.passedStageIds);
  const learnedSet = new Set(progress.learnedStageIds);
  const startStageId = getRecommendedStartStage(progress.entryLevel);
  const startOrder = MAIN_STAGES.find((s) => s.id === startStageId)?.order ?? 1;

  const activeStage = MAIN_STAGES.find((s) => s.id === progress.activeStageId) || MAIN_STAGES[0];
  const latestQuiz = progress.quizResults[activeStage.id];

  if (latestQuiz && !latestQuiz.passed) {
    return `${activeStage.shortName}：自检暂未通过（${latestQuiz.score}/${latestQuiz.total}），请先看错题提示再重交一次。`;
  }
  if (learnedSet.has(activeStage.id) && !passedSet.has(activeStage.id)) {
    return `${activeStage.shortName}：已标已学待自检，完成本阶段 3 道离线自检即可确认通过。`;
  }

  const nextPending = MAIN_STAGES.find((s) => s.order >= startOrder && !passedSet.has(s.id));
  if (nextPending) {
    return `推进「${nextPending.title}」（只补「先学什么」里不会的部分，做到「会什么就够」后再自检）。`;
  }

  return 'FSEC 电控主线 5 个阶段已全部自检通过，可下载短报告发给带教者并按需选修电机/PCB。';
}

export function buildShortReportMarkdown(progress) {
  const clean = normalizeProgress(progress);
  const entryObj = ENTRY_LEVELS.find((e) => e.id === clean.entryLevel) || ENTRY_LEVELS[0];
  const activeStage = MAIN_STAGES.find((s) => s.id === clean.activeStageId) || MAIN_STAGES[0];
  const passedSet = new Set(clean.passedStageIds);
  const learnedSet = new Set(clean.learnedStageIds);

  const passedLines = MAIN_STAGES
    .filter((s) => passedSet.has(s.id))
    .map((s) => `- [x] ${s.title}`);

  const learnedOnlyLines = MAIN_STAGES
    .filter((s) => learnedSet.has(s.id) && !passedSet.has(s.id))
    .map((s) => `- [ ] ${s.title}（已学 · 待自检）`);

  const stuckItems = [];
  for (const stage of MAIN_STAGES) {
    const q = clean.quizResults[stage.id];
    if (q && !q.passed && Array.isArray(q.wrongItems) && q.wrongItems.length > 0) {
      const hints = q.wrongItems.map((w) => w.hint).join('；');
      stuckItems.push(`- ${stage.shortName}（${q.score}/${q.total}）：${hints}`);
    }
  }
  if (clean.stuckNote.trim()) {
    stuckItems.push(`- 学员补充卡点：${clean.stuckNote.trim()}`);
  }

  const stageQuizLines = [];
  for (const stage of MAIN_STAGES) {
    const q = clean.quizResults[stage.id];
    if (!q) {
      stageQuizLines.push(`- ${stage.shortName}：尚未提交自检`);
      continue;
    }
    const statusLabel = q.passed ? '已通过' : '未通过';
    const reviewList = Array.isArray(q.wrongItems)
      ? q.wrongItems.map((w) => w.hint).filter(Boolean)
      : [];
    const reviewSuffix = !q.passed && reviewList.length > 0 ? `；待复习知识点：${reviewList.join('；')}` : '';
    stageQuizLines.push(`- ${stage.shortName}：最近一次 ${q.score}/${q.total}（${statusLabel}）${reviewSuffix}`);
  }

  const nextAction = computeNextRecommendation(clean);

  const lines = [
    '# FSEC 电控新人学习短报告',
    '',
    `- **学到哪**：当前位于「${activeStage.title}」（起点入口：${entryObj.label}；STM32 选库：${clean.stm32Lib === 'stdlib' ? '标准库' : 'HAL 库'}）`,
    `- **更新时间**：${clean.updatedAt}`,
    '',
    '## 已通过（离线自检通过）',
    ...(passedLines.length ? passedLines : ['- 暂无']),
    '',
    '## 已学待测',
    ...(learnedOnlyLines.length ? learnedOnlyLines : ['- 暂无']),
    '',
    '## 各阶段最近一次自检结果与待复习知识点',
    ...stageQuizLines,
    '',
    '## 当前卡点',
    ...(stuckItems.length ? stuckItems : ['- 暂无卡点记录']),
    '',
    '## 下一步',
    `- ${nextAction}`,
    '',
    '---',
    '说明：本报告由纯静态学习站本地生成（不含整套题目答案），可由学员自行发给带教者。'
  ];

  return lines.join('\n');
}
