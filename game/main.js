/**
 * Ca Trực Bể Sinh Học — Main SCADA Control Room & Active Shift Loop
 * Integrates rules.js, renderer.js, microscope.js, audio.js, and design/levels.json.
 */

import {
  INTERVENTIONS,
  simulateDay,
  previewLiveState,
  round,
  clamp,
} from './rules.js';
import { PlantRenderer } from './renderer.js';
import { MicroscopeView } from './microscope.js';
import { PlantAudio } from './audio.js';
import { createGaAdapter } from './ga-adapter.js';

const STORAGE_KEY = 'bioreactor_shift_completed_v2';
const GUIDE_SEEN_KEY = 'bioreactor_coach_seen_v3';
const DAY_DURATION_SEC = 18;
const SPARK_SAMPLE_INTERVAL = 0.6;
const SPARK_MAX_POINTS = 48;
const HUD_REFRESH_INTERVAL = 0.1;

const $ = (id) => document.getElementById(id);

const DOM = {
  topbarLed: $('topbar-led'),
  btnShifts: $('btn-shifts'),
  shiftCode: $('shift-code'),
  shiftTitle: $('shift-title'),

  clockDay: $('clock-day'),
  clockTime: $('clock-time'),
  clockBarFill: $('clock-bar-fill'),

  btnPause: $('btn-pause'),
  btnWait: $('btn-wait'),
  btnSpeed1x: $('btn-speed-1x'),
  btnSpeed2x: $('btn-speed-2x'),
  btnCommitDay: $('btn-commit-day'),

  statCompliantPill: $('stat-compliant-pill'),
  statCompliant: $('stat-compliant'),
  statBudgetPill: $('stat-budget-pill'),
  statBudget: $('stat-budget'),

  btnGuide: $('btn-guide'),
  btnMicroscope: $('btn-microscope'),
  btnFormulas: $('btn-formulas'),
  btnAudio: $('btn-audio'),
  btnReset: $('btn-reset'),

  goalBar: $('goal-bar'),
  goalBarText: $('goal-bar-text'),
  goalStatusPill: $('goal-status-pill'),

  canvasStage: $('canvas-stage'),
  plantCanvas: $('plant-canvas'),
  worldActionBar: $('world-action-bar'),
  radioToast: $('radio-toast'),
  radioAvatar: $('radio-avatar'),
  radioSpeaker: $('radio-speaker'),
  radioRole: $('radio-role'),
  radioEvent: $('radio-event'),
  btnRadioToggle: $('btn-radio-toggle'),
  radioText: $('radio-text'),
  influentChips: $('influent-chips'),

  hintPopover: $('hint-popover'),
  btnHintClose: $('btn-hint-close'),
  hintText: $('hint-text'),

  kpiStrip: $('kpi-strip'),

  ctrlCardSrt: $('ctrl-card-srt'),
  btnQuickSrt: $('btn-quick-srt'),
  valSrt: $('val-srt'),
  sliderSrt: $('slider-srt'),
  subSrtLeft: $('sub-srt-left'),
  subSrtRight: $('sub-srt-right'),

  ctrlCardDo: $('ctrl-card-do'),
  btnQuickDo: $('btn-quick-do'),
  valDo: $('val-do'),
  sliderDo: $('slider-do'),
  subDoLeft: $('sub-do-left'),
  subDoRight: $('sub-do-right'),

  ctrlCardIr: $('ctrl-card-ir'),
  valIr: $('val-ir'),
  sliderIr: $('slider-ir'),
  subIrLeft: $('sub-ir-left'),
  subIrRight: $('sub-ir-right'),
  irLockOverlay: $('ir-lock-overlay'),

  ctrlCardAlk: $('ctrl-card-alk'),
  alkDeferPill: $('alk-defer-pill'),
  valAlk: $('val-alk'),
  sliderAlk: $('slider-alk'),
  subAlkLeft: $('sub-alk-left'),
  subAlkRight: $('sub-alk-right'),

  interventionDock: $('intervention-dock'),
  dockTitle: $('dock-title'),
  badgeSvi: $('badge-svi'),
  badgeFoam: $('badge-foam'),
  badgeRising: $('badge-rising'),
  btnIntChlorine: $('btn-int-chlorine'),
  btnIntFoam: $('btn-int-foam'),
  btnIntBoostRas: $('btn-int-boost-ras'),
  btnIntMbr: $('btn-int-mbr'),

  btnHint: $('btn-hint'),
  btnLog: $('btn-log'),
  logCount: $('log-count'),

  modalMicroscope: $('modal-microscope'),
  microscopeCanvas: $('microscope-canvas'),
  microBadge: $('micro-badge'),
  microConditionTag: $('micro-condition-tag'),
  microTitle: $('micro-title'),
  microSummary: $('micro-summary'),
  microRemedy: $('micro-remedy'),
  microMetricsGrid: $('micro-metrics-grid'),

  modalFormulas: $('modal-formulas'),
  formulasLiveGrid: $('formulas-live-grid'),

  modalShifts: $('modal-shifts'),
  shiftList: $('shift-list'),

  modalLog: $('modal-log'),
  logList: $('log-list'),

  modalResult: $('modal-result'),
  resultBanner: $('result-banner'),
  resultBadge: $('result-badge'),
  resultTitle: $('result-title'),
  resultSubtitle: $('result-subtitle'),
  resultStats: $('result-stats'),
  resultAnalysis: $('result-analysis'),
  btnResultReplay: $('btn-result-replay'),
  btnResultNext: $('btn-result-next'),

  modalGuide: $('modal-guide'),
  btnGuideStart: $('btn-guide-start'),

  coachLayer: $('coach-layer'),
  coachSpotlight: $('coach-spotlight'),
  coachConfirmToast: $('coach-confirm-toast'),
  coachPopover: $('coach-popover'),
  coachArrow: $('coach-arrow'),
  coachStepBadge: $('coach-step-badge'),
  coachTargetName: $('coach-target-name'),
  btnCoachSkip: $('btn-coach-skip'),
  coachPromptText: $('coach-prompt-text'),
  coachDots: $('coach-dots'),
  btnCoachReplayCa1: $('btn-coach-replay-ca1'),
  btnCoachSummary: $('btn-coach-summary'),
  coachLive: $('coach-live'),
};

const appState = {
  shifts: [],
  shiftIndex: 0,
  shift: null,
  state: null,
  live: null,
  controls: { srt: 8, doSet: 2.0, ir: 0, alkDose: 0, intervention: 'none' },
  dayProgress: 0,
  speed: 1,
  paused: false,
  shiftFinished: false,
  activeModalId: null,
  selectedHotspot: null,
  highlightTimer: null,
  shiftLog: [],
  sparkHistory: {
    bCOD: [],
    TSS: [],
    NH4: [],
    NO3: [],
    alk: [],
    tmp: [],
  },
  completedShifts: loadCompletedShifts(),
  lastFrameTime: 0,
  sparkAccum: 0,
  hudAccum: 0,
  lastAlarmFlag: false,
  lastWorldActionsKey: '',
  actionFeedbackSeq: 0,
  lastActionFeedbackText: '',
  coach: {
    active: false,
    mode: 'ca1',
    stepIndex: 0,
    confirmTimer: null,
    targetEl: null,
  },
};

const audio = new PlantAudio();
let renderer = null;
let microscope = null;

function loadCompletedShifts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed) : new Set();
  } catch {
    return new Set();
  }
}

function saveCompletedShifts() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...appState.completedShifts]));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function getCurrentInfluent() {
  const { shift, state } = appState;
  if (!shift || !shift.schedule || shift.schedule.length === 0) {
    return { day: 1, Q: 10000, bCOD: 260, TKN: 25, alkIn: 180, temp: 20, grease: 5, nbVSS: 22 };
  }
  const idx = clamp(state.day, 0, shift.schedule.length - 1);
  return shift.schedule[idx];
}

function getInitials(speaker) {
  const clean = String(speaker || 'KS').replace(/^[^.\s]+\.\s*/, '').trim();
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'KS';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

function formatShiftClock(progress01) {
  // Operational day runs 06:00 -> next-day 06:00 (24h cycle)
  const totalMinutes = Math.floor(clamp(progress01, 0, 0.999) * 24 * 60);
  const hh = (6 + Math.floor(totalMinutes / 60)) % 24;
  const mm = Math.floor((totalMinutes % 60) / 10) * 10;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function resetSparkHistory() {
  appState.sparkHistory = {
    bCOD: [],
    TSS: [],
    NH4: [],
    NO3: [],
    alk: [],
    tmp: [],
  };
}

function recordSparkSample(sample) {
  if (!sample) return;
  const push = (arr, val) => {
    if (val == null || !Number.isFinite(Number(val))) return;
    arr.push(Number(val));
    if (arr.length > SPARK_MAX_POINTS) arr.shift();
  };
  push(appState.sparkHistory.bCOD, sample.S_eff);
  push(appState.sparkHistory.TSS, sample.TSS_eff);
  push(appState.sparkHistory.NH4, sample.NH4_eff);
  push(appState.sparkHistory.NO3, sample.NO3_eff);
  push(appState.sparkHistory.alk, sample.alkRem);
  if (sample.tmp != null) {
    push(appState.sparkHistory.tmp, sample.tmp);
  }
}

function getPreviewProgress() {
  if (appState.dayProgress < 0.02 && (appState.paused || appState.coach.active)) {
    return 0.85;
  }
  return Math.min(1, appState.dayProgress);
}

/* ============================================================================
 * INTERACTIVE IN-SCENE COACH / SPOTLIGHT TOUR (Game-Anything Onboarding)
 * ============================================================================ */
const CA1_COACH_STEPS = [
  {
    action: 'raise-do',
    badge: '1/3',
    targetName: 'Máy thổi khí DO',
    hotspot: 'blower',
    getTarget: () => DOM.worldActionBar?.querySelector('[data-ga-action="raise-do"]') || DOM.ctrlCardDo,
    prompt: 'DO thấp (0.7). Bấm ⚡ Bật DO 2.0 (hoặc kéo DO ≥ 2.0) để bật bọt khí!',
    confirm: '✓ Tốt! Bọt khí đã bật, bCOD đang giảm!',
  },
  {
    action: 'raise-srt',
    badge: '2/3',
    targetName: 'Van xả bùn SRT',
    hotspot: 'was_valve',
    getTarget: () => DOM.worldActionBar?.querySelector('[data-ga-action="raise-srt"]') || DOM.ctrlCardSrt,
    prompt: 'Bấm ⚡ Đặt SRT 6.0 (hoặc kéo SRT 5–8d) để giữ đủ vi sinh vật!',
    confirm: '✓ Đủ sinh khối! bCOD & TSS đã chuyển XANH.',
  },
  {
    action: 'commit-day',
    badge: '3/3',
    targetName: 'Chốt Ngày 1',
    hotspot: null,
    getTarget: () => DOM.worldActionBar?.querySelector('[data-ga-action="commit-day"]') || DOM.btnCommitDay,
    prompt: 'Mục tiêu CA 01 đã XANH! Bấm ⏭ Chốt ngày để hoàn tất Ngày 1.',
    confirm: '✓ Hoàn tất Ngày 1! Ca trực chạy tự động — giữ đèn XANH nhé.',
  },
];

function getShiftCoachStep(shift) {
  if (!shift) return null;
  const id = shift.id;
  if (id === 'shift-2') {
    return {
      action: 'adjust-alk',
      badge: 'CA 02',
      targetName: 'Phễu NaOH (Kiềm)',
      hotspot: 'alkali',
      getTarget: () => DOM.ctrlCardAlk,
      prompt: 'Nitrat hóa ngốn 7.14 g Kiềm/g N! Nâng SRT ≥ 7d, DO ≥ 2.0 và châm Kiềm ~150 g/m³ để pH ≥ 6.8.',
      confirm: '✓ Đã hiểu! Tiếp tục giữ NH₄-N ≤ 5 & Kiềm dư ≥ 70 g/m³.',
    };
  }
  if (id === 'shift-3') {
    return {
      action: 'adjust-srt-cold',
      badge: 'CA 03',
      targetName: 'Van xả bùn SRT (12°C)',
      hotspot: 'was_valve',
      getTarget: () => DOM.ctrlCardSrt,
      prompt: 'Nước lạnh 12°C làm AOB chậm lại! Tăng SRT lên 11–13 ngày và DO ≥ 2.5 để tránh rửa trôi AOB.',
      confirm: '✓ Đã sẵn sàng đối phó sốc lạnh 12°C!',
    };
  }
  if (id === 'shift-4') {
    return {
      action: 'adjust-ir',
      badge: 'CA 04',
      targetName: 'Tuần hoàn nội IR',
      hotspot: 'anoxic',
      getTarget: () => DOM.ctrlCardIr,
      prompt: 'Ngăn thiếu khí đã mở! Kéo IR lên 2.5–3.5×Q để khử NO₃-N ≤ 9, hoàn kiềm 3.57 & tiết kiệm O₂ 2.86.',
      confirm: '✓ Bơm IR đã chạy! Bạn có thể giảm bớt liều châm Kiềm.',
    };
  }
  if (id === 'shift-5') {
    return {
      action: 'rescue-sludge',
      badge: 'CA 05',
      targetName: 'Can thiệp sự cố',
      hotspot: 'clarifier',
      getTarget: () => DOM.interventionDock,
      prompt: 'Bùn đang bung sợi (SVI 190) & nổi bọt 68%! Nâng DO ≥ 2.2, hạ SRT ≤ 10 và bấm Clo RAS / Vớt bọt đang nhấp nháy đỏ.',
      confirm: '✓ Đã kích hoạt cứu hộ bùn hoạt tính!',
    };
  }
  if (id === 'shift-6') {
    return {
      action: 'rescue-rising',
      badge: 'CA 06',
      targetName: 'Tuần hoàn IR & Tăng RAS',
      hotspot: 'anoxic',
      getTarget: () => DOM.ctrlCardIr,
      prompt: 'Nước ấm 25°C gây trồi bùn N₂! Kéo IR 3.0–3.5×Q để hạ NO₃-N và bấm ⚡ Tăng RAS đang báo động.',
      confirm: '✓ Đã dập trồi bùn bể lắng!',
    };
  }
  return {
    action: 'mbr-control',
    badge: 'CA 07 (MBR)',
    targetName: 'Màng MBR & Máy thổi khí',
    hotspot: 'clarifier',
    getTarget: () => DOM.ctrlCardDo,
    prompt: 'Giữ DO ≥ 2.5 mg/L để thổi sạch màng MBR, IR ~1.2×Q, và bấm 💧 Rửa MBR ngay khi TMP tiệm cận 35 kPa!',
    confirm: '✓ Sẵn sàng vận hành cụm màng MBR!',
  };
}

function getActiveCoachStep() {
  if (!appState.coach.active) return null;
  if (appState.coach.mode === 'ca1') {
    return CA1_COACH_STEPS[appState.coach.stepIndex] || null;
  }
  return getShiftCoachStep(appState.shift);
}

function clearCoachTargetClass() {
  if (appState.coach.targetEl) {
    appState.coach.targetEl.classList.remove('is-coach-target');
    appState.coach.targetEl = null;
  }
  [DOM.ctrlCardDo, DOM.ctrlCardSrt, DOM.ctrlCardIr, DOM.ctrlCardAlk, DOM.interventionDock, DOM.btnCommitDay].forEach((el) => {
    if (el) el.classList.remove('is-coach-target');
  });
  if (DOM.worldActionBar) {
    DOM.worldActionBar.querySelectorAll('.world-action-btn.is-coach-target').forEach((el) => {
      el.classList.remove('is-coach-target');
    });
  }
}

function showCoachConfirm(actionId, text, durationMs = 4200) {
  if (!DOM.coachConfirmToast || !text) return;
  clearTimeout(appState.coach.confirmTimer);
  DOM.coachConfirmToast.textContent = text;
  DOM.coachConfirmToast.dataset.gaConfirmed = actionId;
  DOM.coachConfirmToast.hidden = false;
  appState.coach.confirmTimer = setTimeout(() => {
    DOM.coachConfirmToast.hidden = true;
    delete DOM.coachConfirmToast.dataset.gaConfirmed;
  }, durationMs);
}

function syncCoachQuickButtons() {
  const step = getActiveCoachStep();
  const isCa1Step0 = Boolean(appState.coach.active && appState.coach.mode === 'ca1' && appState.coach.stepIndex === 0);
  const isCa1Step1 = Boolean(appState.coach.active && appState.coach.mode === 'ca1' && appState.coach.stepIndex === 1);
  if (DOM.btnQuickDo) {
    DOM.btnQuickDo.hidden = !isCa1Step0;
  }
  if (DOM.btnQuickSrt) {
    DOM.btnQuickSrt.hidden = !isCa1Step1;
  }
  if (DOM.btnCoachReplayCa1) {
    DOM.btnCoachReplayCa1.hidden = !appState.coach.active || appState.coach.mode === 'ca1';
  }
  if (step && DOM.coachPopover) {
    DOM.coachPopover.dataset.gaPrompt = step.action;
  }
}

function layoutCoachOverlay() {
  if (DOM.coachSpotlight) DOM.coachSpotlight.hidden = true;
  const step = getActiveCoachStep();
  if (!step || appState.activeModalId) {
    if (DOM.coachPopover) DOM.coachPopover.hidden = true;
    clearCoachTargetClass();
    return;
  }

  const target = step.getTarget?.();
  if (!target || !DOM.canvasStage) return;

  const rect = target.getBoundingClientRect();
  const stageRect = DOM.canvasStage.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || stageRect.width <= 0) return;

  clearCoachTargetClass();
  target.classList.add('is-coach-target');
  appState.coach.targetEl = target;

  DOM.coachPopover.hidden = false;
  const popW = DOM.coachPopover.offsetWidth || Math.min(350, stageRect.width - 16);
  const relCenterX = (rect.left + rect.width / 2) - stageRect.left;
  const left = clamp(Math.round(relCenterX - popW / 2), 8, Math.max(8, Math.round(stageRect.width - popW - 8)));

  DOM.coachPopover.dataset.placement = 'above';
  DOM.coachPopover.style.left = `${left}px`;
  DOM.coachPopover.style.top = 'auto';
  DOM.coachPopover.style.bottom = '62px';

  if (DOM.coachArrow) {
    const arrowX = clamp(Math.round(relCenterX - left - 6), 18, Math.max(20, popW - 28));
    DOM.coachArrow.style.left = `${arrowX}px`;
  }
}

function renderCoachState(scrollIfNeeded = false) {
  const step = getActiveCoachStep();
  syncCoachQuickButtons();

  if (!step) {
    if (DOM.coachSpotlight) DOM.coachSpotlight.hidden = true;
    if (DOM.coachPopover) {
      DOM.coachPopover.hidden = true;
      delete DOM.coachPopover.dataset.gaPrompt;
    }
    clearCoachTargetClass();
    updateGoalBar();
    return;
  }

  DOM.coachStepBadge.textContent = step.badge;
  DOM.coachTargetName.textContent = step.targetName;
  DOM.coachPromptText.textContent = step.prompt;
  DOM.coachPopover.dataset.gaPrompt = step.action;

  if (DOM.coachDots) {
    if (appState.coach.mode === 'ca1') {
      DOM.coachDots.hidden = false;
      DOM.coachDots.innerHTML = CA1_COACH_STEPS.map((_, i) => {
        const cls = i < appState.coach.stepIndex ? 'is-done' : i === appState.coach.stepIndex ? 'is-active' : '';
        return `<span class="coach-dot ${cls}"></span>`;
      }).join('');
    } else {
      DOM.coachDots.hidden = true;
    }
  }

  appState.selectedHotspot = step.hotspot;
  pushRendererState();
  updateGoalBar();
  layoutCoachOverlay(scrollIfNeeded);
}

function startInteractiveCoach(mode = 'ca1') {
  appState.coach.active = true;
  appState.coach.mode = mode;
  appState.coach.stepIndex = 0;
  appState.paused = true;
  syncPlaybackUI();

  // Refresh live preview at projected state so KPI & canvas reflect current settings immediately
  if (appState.shift && !appState.shiftFinished) {
    appState.live = previewLiveState(
      appState.state,
      appState.controls,
      getCurrentInfluent(),
      appState.shift.plant,
      getPreviewProgress()
    );
    renderKpiStrip();
    updateConsoleSubmetrics();
    updateTopbarStats();
  }

  renderCoachState(true);
}

function finishInteractiveCoach({ unpause = true, confirmId = null, confirmText = null } = {}) {
  appState.coach.active = false;
  appState.coach.stepIndex = 0;
  appState.selectedHotspot = null;
  try {
    localStorage.setItem(GUIDE_SEEN_KEY, '1');
  } catch {
    // ignore
  }
  clearCoachTargetClass();
  syncCoachQuickButtons();
  if (DOM.coachSpotlight) DOM.coachSpotlight.hidden = true;
  if (DOM.coachPopover) {
    DOM.coachPopover.hidden = true;
    delete DOM.coachPopover.dataset.gaPrompt;
  }
  if (confirmId && confirmText) {
    showCoachConfirm(confirmId, confirmText, 4500);
  }
  if (unpause && !appState.shiftFinished) {
    appState.paused = false;
    syncPlaybackUI();
  }
  updateGoalBar();
  pushRendererState();
}

function checkCoachProgress(triggerSource) {
  if (!appState.coach.active) return;

  if (appState.coach.mode !== 'ca1') {
    const shiftStep = getShiftCoachStep(appState.shift);
    if (triggerSource === 'commit' || triggerSource === 'play') {
      finishInteractiveCoach({
        unpause: true,
        confirmId: shiftStep?.action || 'shift-guide',
        confirmText: shiftStep?.confirm || '✓ Đã sẵn sàng vận hành ca trực!',
      });
    }
    return;
  }

  const idx = appState.coach.stepIndex;
  const step = CA1_COACH_STEPS[idx];
  if (!step) return;

  if (idx === 0 && appState.controls.doSet >= 1.8) {
    audio.playDayPass();
    if (renderer) {
      renderer.triggerEffect('floating_text', { text: 'DO bật ✓ Bọt khí tăng!', color: '#2ec4a6', zone: 'aerobic' });
    }
    showCoachConfirm(step.action, step.confirm, 4200);
    appState.coach.stepIndex = 1;
    renderCoachState(true);
  } else if (idx === 1 && appState.controls.srt >= 5.0) {
    audio.playDayPass();
    if (renderer) {
      renderer.triggerEffect('floating_text', { text: 'Sinh khối đủ ✓', color: '#22c55e', zone: 'was_valve' });
    }
    showCoachConfirm(step.action, step.confirm, 4200);
    appState.coach.stepIndex = 2;
    renderCoachState(true);
  } else if (idx === 2 && (triggerSource === 'commit' || triggerSource === 'play')) {
    const confirmMsg = triggerSource === 'play'
      ? '✓ Đồng hồ đã chạy! Theo dõi bộ đàm & giữ bCOD, TSS luôn XANH.'
      : step.confirm;
    finishInteractiveCoach({
      unpause: true,
      confirmId: step.action,
      confirmText: confirmMsg,
    });
  }
}

function updateGoalBar() {
  const { shift, live } = appState;
  if (!shift || !DOM.goalBarText || !DOM.goalStatusPill) return;
  const t = shift.plant.targets || {};
  const parts = [`bCOD≤${t.bCOD}`, `TSS≤${t.TSS}`];
  if (t.NH4 != null) parts.push(`NH₄≤${t.NH4}`);
  if (t.NO3 != null) parts.push(`NO₃≤${t.NO3}`);
  if (t.alk != null) parts.push(`Kiềm≥${t.alk}`);
  if (t.tmp != null) parts.push(`TMP≤${t.tmp}`);

  DOM.goalBarText.textContent = `${shift.code}: ${parts.join(' · ')} (${shift.minCompliantDays}/${shift.days}d)`;

  DOM.goalStatusPill.classList.remove('is-ok', 'is-fail');
  if (appState.lastActionFeedbackText) {
    DOM.goalStatusPill.classList.add(live && live.allCompliant ? 'is-ok' : 'is-fail');
    DOM.goalStatusPill.textContent = appState.lastActionFeedbackText;
    return;
  }
  if (appState.coach.active) {
    DOM.goalStatusPill.textContent = `⏸ ${appState.coach.mode === 'ca1' ? `Bước ${appState.coach.stepIndex + 1}/3` : shift.code}`;
  } else if (live && live.allCompliant) {
    DOM.goalStatusPill.classList.add('is-ok');
    DOM.goalStatusPill.textContent = '✓ XANH';
  } else {
    DOM.goalStatusPill.classList.add('is-fail');
    DOM.goalStatusPill.textContent = '⚠ VƯỢT';
  }
}

/* ============================================================================
 * SHIFT LIFECYCLE
 * ============================================================================ */
function loadShift(index, options = {}) {
  const safeIdx = clamp(index, 0, appState.shifts.length - 1);
  const shift = appState.shifts[safeIdx];
  if (!shift) return;

  // Reset any previous coach state cleanly
  appState.coach.active = false;
  appState.coach.stepIndex = 0;
  clearCoachTargetClass();

  appState.shiftIndex = safeIdx;
  appState.shift = shift;
  appState.state = {
    day: 0,
    compliantDays: 0,
    totalCost: 0,
    pH: shift.initialState?.pH ?? 7.1,
    svi: shift.initialState?.svi ?? 105,
    foam: shift.initialState?.foam ?? 10,
    rising: shift.initialState?.rising ?? 0,
    tmp: shift.plant?.mode === 'mbr' ? (shift.initialState?.tmp ?? 16) : null,
  };
  appState.controls = {
    srt: shift.defaultControls?.srt ?? 8,
    doSet: shift.defaultControls?.doSet ?? 2.0,
    ir: shift.plant?.hasAnoxic ? (shift.defaultControls?.ir ?? 0) : 0,
    alkDose: shift.defaultControls?.alkDose ?? 0,
    intervention: 'none',
  };
  appState.dayProgress = 0;
  appState.paused = Boolean(options.startCoach);
  appState.shiftFinished = false;
  appState.selectedHotspot = null;
  appState.shiftLog = [];
  appState.sparkAccum = 0;
  appState.hudAccum = 0;
  appState.lastAlarmFlag = false;
  resetSparkHistory();

  DOM.hintPopover.hidden = true;
  DOM.hintText.textContent = shift.hint || '';

  // Sync topbar title & shift-specific controls (Progressive Disclosure)
  DOM.shiftCode.textContent = shift.code;
  DOM.shiftTitle.textContent = shift.title;

  const hasAnoxic = Boolean(shift.plant?.hasAnoxic);
  DOM.ctrlCardIr.classList.toggle('is-locked', !hasAnoxic);
  DOM.irLockOverlay.hidden = hasAnoxic;
  DOM.sliderIr.disabled = !hasAnoxic;
  DOM.ctrlCardIr.querySelectorAll('.step-btn').forEach((btn) => {
    btn.disabled = !hasAnoxic;
  });

  const alkDeferred = shift.plant?.targets?.alk == null && shift.plant?.targets?.NH4 == null;
  DOM.ctrlCardAlk.classList.toggle('is-secondary', alkDeferred);
  if (DOM.alkDeferPill) {
    DOM.alkDeferPill.hidden = !alkDeferred;
  }

  const isMBR = shift.plant?.mode === 'mbr';
  DOM.btnIntMbr.hidden = !isMBR;
  DOM.btnIntBoostRas.hidden = isMBR;

  syncControlInputs();
  syncPlaybackUI();

  // Compute initial live preview & seed 2 sparkline points so chart renders immediately
  const inf = getCurrentInfluent();
  appState.live = previewLiveState(
    appState.state,
    appState.controls,
    inf,
    shift.plant,
    options.startCoach ? 0.85 : 0
  );
  recordSparkSample(appState.live);
  recordSparkSample(appState.live);

  updateRadioDispatch(inf, false);
  renderKpiStrip();
  updateConsoleSubmetrics();
  syncInterventionButtons();
  updateTopbarStats();
  updateGoalBar();
  syncWorldActions();
  renderLogModal();
  if (renderer && typeof renderer.resetVisualBaseline === 'function') {
    renderer.resetVisualBaseline();
  }
  pushRendererState();

  if (options.startCoach) {
    startInteractiveCoach(safeIdx === 0 ? 'ca1' : 'shift');
  } else {
    renderCoachState(false);
  }
}

function commitCurrentDay(opts = {}) {
  const { suppressResultModal = false } = opts;
  const { shift, state, controls } = appState;
  if (!shift || appState.shiftFinished || state.day >= shift.days) return;

  const inf = getCurrentInfluent();
  const nextState = simulateDay(state, controls, inf, shift.plant);
  appState.state = nextState;
  appState.dayProgress = 0;
  appState.sparkAccum = 0;

  recordSparkSample(nextState);

  appState.shiftLog.push({
    day: nextState.day,
    event: inf.event,
    influent: inf,
    result: nextState,
  });

  // Reset one-shot intervention for next day
  appState.controls.intervention = 'none';
  syncInterventionButtons();

  // Audio + Canvas Juice
  if (nextState.allCompliant) {
    audio.playDayPass();
    renderer.triggerEffect('day_pass', { text: `NGÀY ${nextState.day}: QCVN ĐẠT ✓` });
    if (shift.plant.hasAnoxic && nextState.alkRecovered >= 25) {
      renderer.triggerEffect('floating_text', {
        text: `+${round(nextState.alkRecovered, 0)} Kiềm (3.57×ΔN)`,
        color: '#2ec4a6',
        zone: 'anoxic',
      });
    } else if (nextState.O2_credit_kg >= 80) {
      renderer.triggerEffect('floating_text', {
        text: `O₂ -${nextState.O2_credit_kg} kg/d`,
        color: '#2ec4a6',
        zone: 'aerobic',
      });
    } else {
      renderer.triggerEffect('floating_text', {
        text: `SVI ${nextState.svi} ✓`,
        color: '#22c55e',
        zone: 'clarifier',
      });
    }
  } else {
    audio.playDayFail();
    renderer.triggerEffect('day_fail', { text: `NGÀY ${nextState.day}: VƯỢT QCVN ✕` });
    if (nextState.aobWashout) {
      renderer.triggerEffect('floating_text', {
        text: 'Rửa trôi AOB!',
        color: '#ef4444',
        zone: 'aerobic',
      });
    } else if (nextState.tmp != null && nextState.tmp > (shift.plant.targets?.tmp ?? 35)) {
      renderer.triggerEffect('floating_text', {
        text: `TMP ${nextState.tmp} kPa!`,
        color: '#ef4444',
        zone: 'clarifier',
      });
    } else if (nextState.alkRem < 70) {
      renderer.triggerEffect('floating_text', {
        text: `Tụt kiềm pH ${nextState.pH}!`,
        color: '#f59e0b',
        zone: 'alkali',
      });
    }
  }

  renderLogModal();
  updateTopbarStats();

  // Check end of shift
  if (nextState.day >= shift.days) {
    if (!suppressResultModal) {
      finishShift();
    } else {
      syncWorldActions();
      pushRendererState();
    }
    return;
  }

  // Advance to next day
  const nextInf = getCurrentInfluent();
  appState.live = previewLiveState(appState.state, appState.controls, nextInf, shift.plant, 0);
  updateRadioDispatch(nextInf, true);
  audio.playRadio();
  renderKpiStrip();
  updateConsoleSubmetrics();
  syncInterventionButtons();
  updateGoalBar();
  syncWorldActions();
  pushRendererState();
  checkCoachProgress('commit');
}

function finishShift() {
  const { shift, state } = appState;
  appState.shiftFinished = true;
  appState.paused = true;
  syncPlaybackUI();

  const passedCompliance = state.compliantDays >= shift.minCompliantDays;
  const withinBudget = state.totalCost <= shift.budget;
  const victory = passedCompliance && withinBudget;

  if (victory) {
    appState.completedShifts.add(shift.id);
    saveCompletedShifts();
    audio.playVictory();
  } else {
    audio.playDefeat();
  }

  DOM.resultBanner.classList.toggle('is-fail', !victory);
  DOM.resultBadge.textContent = victory ? 'ĐẠT CHUẨN QCVN ✓' : 'CHƯA ĐẠT YÊU CẦU ✕';
  DOM.resultTitle.textContent = victory
    ? `Hoàn thành xuất sắc ${shift.code}!`
    : `Cần điều chỉnh lại ${shift.code}`;
  DOM.resultSubtitle.textContent = shift.title;

  DOM.resultStats.innerHTML = `
    <div class="res-stat">
      <span class="res-stat-k">Ngày đạt QCVN</span>
      <span class="res-stat-v" style="color:${passedCompliance ? '#22c55e' : '#e5534b'}">${state.compliantDays}/${shift.days} (YC ≥ ${shift.minCompliantDays})</span>
    </div>
    <div class="res-stat">
      <span class="res-stat-k">Tổng chi phí</span>
      <span class="res-stat-v" style="color:${withinBudget ? '#2ec4a6' : '#e5534b'}">$${state.totalCost} / $${shift.budget}</span>
    </div>
    <div class="res-stat">
      <span class="res-stat-k">SVI / pH cuối ca</span>
      <span class="res-stat-v">${state.svi} / ${state.pH}</span>
    </div>
  `;

  const reasons = [];
  if (!passedCompliance) {
    reasons.push(`Số ngày đạt QCVN (${state.compliantDays}) chưa đạt mức tối thiểu ${shift.minCompliantDays} ngày.`);
  }
  if (!withinBudget) {
    reasons.push(`Chi phí vận hành ($${state.totalCost}) vượt ngân sách $${shift.budget}. Hãy tối ưu DO (tránh thổi khí quá tay) và tận dụng hoàn kiềm / tiết kiệm oxy từ khử nitrat.`);
  }
  if (victory) {
    reasons.push(`Hệ thống vận hành an toàn, cân bằng tốt giữa hiệu quả xử lý QCVN và chi phí năng lượng/hóa chất.`);
  }
  const lastNote = state.notes?.[0] ? `Ghi chú cuối ca: ${state.notes[0]}` : '';
  DOM.resultAnalysis.innerHTML = `<p style="margin:0 0 6px">${escapeHtml(reasons.join(' '))}</p><p style="margin:0;color:#e9f1f5">${escapeHtml(lastNote)}</p>`;

  const hasNext = appState.shiftIndex < appState.shifts.length - 1;
  DOM.btnResultNext.hidden = !hasNext;
  if (hasNext) {
    const nextShift = appState.shifts[appState.shiftIndex + 1];
    DOM.btnResultNext.textContent = `Sang ${nextShift.code} →`;
  }

  openModal('modal-result');
}

/* ============================================================================
 * UI UPDATES — RADIO, KPI SPARKLINES, CONSOLE, TOPBAR
 * ============================================================================ */
function updateRadioDispatch(inf, flash = false) {
  const radio = inf.radio || {
    speaker: 'Tổ trưởng Nam',
    role: 'Điều hành trung tâm',
    text: inf.event || 'Theo dõi chặt chẽ các thông số vận hành.',
    severity: 'info',
  };

  DOM.radioAvatar.textContent = getInitials(radio.speaker);
  DOM.radioSpeaker.textContent = radio.speaker;
  DOM.radioRole.textContent = radio.role;
  DOM.radioEvent.textContent = inf.event || '';
  DOM.radioText.textContent = radio.text;

  DOM.radioToast.classList.remove('severity-info', 'severity-warn', 'severity-alert', 'is-flash');
  DOM.radioToast.classList.add(`severity-${radio.severity || 'info'}`);
  if (flash) {
    void DOM.radioToast.offsetWidth;
    DOM.radioToast.classList.add('is-flash');
  }

  const tempClass = inf.temp <= 15 ? 'is-cold' : inf.temp >= 24 ? 'is-hot' : '';
  const chips = [
    `<span class="inf-chip">Q <strong>${Number(inf.Q).toLocaleString('en-US')}</strong></span>`,
    `<span class="inf-chip">bCOD <strong>${inf.bCOD}</strong></span>`,
    `<span class="inf-chip">TKN <strong>${inf.TKN}</strong></span>`,
    `<span class="inf-chip">Kiềm <strong>${inf.alkIn}</strong></span>`,
    `<span class="inf-chip ${tempClass}">T <strong>${inf.temp}°C</strong></span>`,
  ];
  if (inf.grease >= 12) {
    chips.push(`<span class="inf-chip is-hot">Dầu <strong>${inf.grease}</strong></span>`);
  }
  DOM.influentChips.innerHTML = chips.join('');
}

function buildSparklineSvg(values, threshold, isMinThreshold, color) {
  const W = 78;
  const H = 44;
  const padX = 4;
  const padY = 6;
  const data = values.length >= 2 ? values : values.length === 1 ? [values[0], values[0]] : [0, 0];

  let minV = Math.min(...data);
  let maxV = Math.max(...data);
  if (threshold != null) {
    minV = Math.min(minV, threshold);
    maxV = Math.max(maxV, threshold);
  }
  const span = Math.max(1e-3, maxV - minV);
  const lo = minV - span * 0.16;
  const hi = maxV + span * 0.16;

  const mapY = (v) => padY + (1 - (v - lo) / (hi - lo)) * (H - padY * 2);
  const pts = data.map((v, i) => {
    const x = padX + (i / (data.length - 1)) * (W - padX * 2);
    const y = clamp(mapY(v), 2, H - 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const lastPt = pts[pts.length - 1].split(',');
  let threshLine = '';
  if (threshold != null) {
    const ty = clamp(mapY(threshold), 3, H - 3).toFixed(1);
    threshLine = `<line x1="0" y1="${ty}" x2="${W}" y2="${ty}" stroke="${isMinThreshold ? '#f0a732' : '#e5534b'}" stroke-opacity="0.72" stroke-width="1" stroke-dasharray="3 2" />`;
  }

  return `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
      ${threshLine}
      <polyline fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" points="${pts.join(' ')}" />
      <circle cx="${lastPt[0]}" cy="${lastPt[1]}" r="2.4" fill="${color}" />
    </svg>
  `;
}

function renderKpiStrip() {
  const { shift, live } = appState;
  if (!shift || !live) return;

  const t = shift.plant.targets || {};
  const isMBR = shift.plant.mode === 'mbr';
  const primaryCards = [];
  const deferredCards = [];

  primaryCards.push({
    key: 'bCOD',
    label: 'bCOD ra',
    val: `${live.S_eff.toFixed(1)}`,
    targetText: `≤ ${t.bCOD} mg/L`,
    ok: live.S_eff <= t.bCOD,
    warn: live.S_eff > t.bCOD * 0.85 && live.S_eff <= t.bCOD,
    history: appState.sparkHistory.bCOD,
    threshold: t.bCOD,
    isMin: false,
  });

  primaryCards.push({
    key: 'TSS',
    label: isMBR ? 'TSS màng' : 'TSS ra',
    val: `${live.TSS_eff.toFixed(1)}`,
    targetText: `≤ ${t.TSS} mg/L`,
    ok: live.TSS_eff <= t.TSS,
    warn: live.TSS_eff > t.TSS * 0.85 && live.TSS_eff <= t.TSS,
    history: appState.sparkHistory.TSS,
    threshold: t.TSS,
    isMin: false,
  });

  if (t.NH4 != null) {
    primaryCards.push({
      key: 'NH4',
      label: 'NH₄-N',
      val: `${live.NH4_eff.toFixed(1)}`,
      targetText: `≤ ${t.NH4} mg/L`,
      ok: live.NH4_eff <= t.NH4,
      warn: live.NH4_eff > t.NH4 * 0.8 && live.NH4_eff <= t.NH4,
      history: appState.sparkHistory.NH4,
      threshold: t.NH4,
      isMin: false,
    });
  } else {
    deferredCards.push({
      key: 'NH4',
      label: 'NH₄-N',
      val: `${live.NH4_eff.toFixed(1)}`,
      unlock: 'CA 02',
    });
  }

  if (t.NO3 != null) {
    primaryCards.push({
      key: 'NO3',
      label: 'NO₃-N',
      val: `${live.NO3_eff.toFixed(1)}`,
      targetText: `≤ ${t.NO3} mg/L`,
      ok: live.NO3_eff <= t.NO3,
      warn: live.NO3_eff > t.NO3 * 0.85 && live.NO3_eff <= t.NO3,
      history: appState.sparkHistory.NO3,
      threshold: t.NO3,
      isMin: false,
    });
  } else {
    deferredCards.push({
      key: 'NO3',
      label: 'NO₃-N',
      val: `${live.NO3_eff.toFixed(1)}`,
      unlock: 'CA 04',
    });
  }

  if (t.alk != null) {
    primaryCards.push({
      key: 'alk',
      label: `Kiềm / pH ${live.pH.toFixed(2)}`,
      val: `${Math.round(live.alkRem)}`,
      targetText: `≥ ${t.alk} g/m³`,
      ok: live.alkRem >= t.alk,
      warn: live.alkRem >= 70 && live.alkRem < 90,
      history: appState.sparkHistory.alk,
      threshold: t.alk,
      isMin: true,
    });
  } else {
    deferredCards.push({
      key: 'alk',
      label: 'Kiềm',
      val: `${Math.round(live.alkRem)}`,
      unlock: 'CA 02',
    });
  }

  if (isMBR && t.tmp != null) {
    primaryCards.push({
      key: 'tmp',
      label: 'TMP màng',
      val: `${live.tmp.toFixed(1)}`,
      targetText: `≤ ${t.tmp} kPa`,
      ok: live.tmp <= t.tmp,
      warn: live.tmp > t.tmp * 0.82 && live.tmp <= t.tmp,
      history: appState.sparkHistory.tmp,
      threshold: t.tmp,
      isMin: false,
    });
  }

  const renderPrimary = (c) => {
    const cls = !c.ok ? 'is-fail' : c.warn ? 'is-warn' : 'is-ok';
    const ledCls = !c.ok ? 'led-fail' : c.warn ? 'led-warn' : 'led-ok';
    const stateLabel = !c.ok ? 'VƯỢT' : c.warn ? 'SÁT' : 'XANH';
    const stroke = !c.ok ? '#e5534b' : c.warn ? '#f0a732' : '#2ec4a6';
    const svg = buildSparklineSvg(c.history, c.threshold, c.isMin, stroke);
    return `
      <div class="kpi-card is-primary ${cls}" data-kpi="${c.key}" data-ga-meter="${c.key}">
        <div class="kpi-top">
          <span class="status-led ${ledCls}"></span>
          <span class="kpi-label">${c.label}</span>
          <span class="kpi-state-tag">${stateLabel}</span>
        </div>
        <div class="kpi-val-row">
          <span class="kpi-val">${c.val}</span>
          <span class="kpi-target">${c.targetText}</span>
        </div>
        <div class="kpi-spark-wrap">${svg}</div>
      </div>
    `;
  };

  const renderDeferred = (d) => `
    <div class="kpi-card is-deferred" data-kpi="${d.key}" title="Chỉ tiêu này chưa chấm điểm ở ${shift.code} (${d.unlock})">
      <div class="kpi-defer-top">
        <span class="kpi-defer-name">${d.label}</span>
        <span class="kpi-defer-val">${d.val}</span>
      </div>
      <span class="kpi-defer-badge">🔒 ${d.unlock}</span>
    </div>
  `;

  if (deferredCards.length > 0) {
    DOM.kpiStrip.classList.add('has-deferred');
    DOM.kpiStrip.innerHTML = `
      <div class="kpi-primary-group">${primaryCards.map(renderPrimary).join('')}</div>
      <div class="kpi-deferred-group" aria-label="Chỉ tiêu mở ở các ca sau">${deferredCards.map(renderDeferred).join('')}</div>
    `;
  } else {
    DOM.kpiStrip.classList.remove('has-deferred');
    DOM.kpiStrip.innerHTML = primaryCards.map(renderPrimary).join('');
  }
}

function syncControlInputs() {
  const c = appState.controls;
  DOM.sliderSrt.value = String(c.srt);
  DOM.valSrt.innerHTML = `${c.srt.toFixed(1)} <small>ngày</small>`;

  DOM.sliderDo.value = String(c.doSet);
  DOM.valDo.innerHTML = `${c.doSet.toFixed(1)} <small>mg/L</small>`;

  DOM.sliderIr.value = String(c.ir);
  DOM.valIr.innerHTML = `${c.ir.toFixed(1)} <small>×Q</small>`;

  DOM.sliderAlk.value = String(c.alkDose);
  DOM.valAlk.innerHTML = `${Math.round(c.alkDose)} <small>g/m³</small>`;
}

function updateConsoleSubmetrics() {
  const { shift, live } = appState;
  if (!shift || !live) return;

  const isMBR = shift.plant.mode === 'mbr';
  const srtWarn = live.aobWashout && shift.plant.targets?.NH4 != null;
  DOM.subSrtLeft.textContent = `SRT_min: ${live.srtMinAOB}d`;
  DOM.subSrtLeft.className = srtWarn ? 'is-alert' : '';
  DOM.subSrtRight.textContent = isMBR && live.X_m != null
    ? `X_m: ${live.X_m}`
    : `MLVSS: ${live.X_aer}`;

  DOM.subDoLeft.textContent = `O₂ ròng: ${live.Ro_net_kg} kg`;
  DOM.subDoRight.textContent = `~$${live.dailyCost}/d`;

  if (shift.plant.hasAnoxic) {
    DOM.subIrLeft.textContent = `SDNR: ${live.sdnr_adj}`;
    DOM.subIrRight.textContent = `ΔN: ${live.dN_denit} mg/L`;
    DOM.subIrRight.className = live.dN_denit >= 10 ? 'is-good' : '';
  } else {
    DOM.subIrLeft.textContent = 'SDNR: —';
    DOM.subIrRight.textContent = 'Khử N: —';
  }

  DOM.subAlkLeft.textContent = `Dư: ${Math.round(live.alkRem)} g/m³`;
  DOM.subAlkLeft.className = live.alkRem < 70 ? 'is-alert' : 'is-good';
  DOM.subAlkRight.textContent = `pH: ${live.pH.toFixed(2)}`;
  DOM.subAlkRight.className = live.pH < 6.8 ? 'is-alert' : '';

  // Sludge mini-badges
  DOM.badgeSvi.textContent = `SVI ${live.svi}`;
  DOM.badgeSvi.className = `mini-badge ${live.svi > 150 ? 'is-danger' : live.svi > 135 ? 'is-warn' : ''}`;

  DOM.badgeFoam.textContent = `Bọt ${live.foam}%`;
  DOM.badgeFoam.className = `mini-badge ${live.foam > 55 ? 'is-danger' : live.foam > 35 ? 'is-warn' : ''}`;

  if (isMBR) {
    DOM.badgeRising.textContent = `TMP ${live.tmp ?? 0}`;
    DOM.badgeRising.className = `mini-badge ${(live.tmp ?? 0) > 35 ? 'is-danger' : (live.tmp ?? 0) > 28 ? 'is-warn' : ''}`;
  } else {
    DOM.badgeRising.textContent = `Trồi ${live.rising}%`;
    DOM.badgeRising.className = `mini-badge ${live.rising > 45 ? 'is-danger' : live.rising > 25 ? 'is-warn' : ''}`;
  }
}

function updateTopbarStats() {
  const { shift, state, live } = appState;
  if (!shift || !state) return;

  const currentDayNum = Math.min(shift.days, state.day + 1);
  DOM.clockDay.textContent = `Ngày ${currentDayNum}/${shift.days}`;
  DOM.clockTime.textContent = formatShiftClock(appState.dayProgress);
  DOM.clockBarFill.style.width = `${Math.round(clamp(appState.dayProgress, 0, 1) * 100)}%`;

  DOM.statCompliant.textContent = `${state.compliantDays}/${shift.minCompliantDays}`;
  DOM.statCompliantPill.classList.toggle('is-good', state.compliantDays >= shift.minCompliantDays);

  DOM.statBudget.textContent = `$${state.totalCost}/$${shift.budget}`;
  DOM.statBudgetPill.classList.toggle('is-over', state.totalCost > shift.budget);

  DOM.logCount.textContent = String(appState.shiftLog.length);

  // Topbar status LED reflects live compliance
  const led = DOM.topbarLed;
  led.classList.remove('led-teal', 'led-ok', 'led-warn', 'led-fail');
  if (live && !live.allCompliant) {
    led.classList.add('led-fail');
  } else if (live && (live.svi > 140 || live.foam > 40 || live.rising > 30 || (live.tmp != null && live.tmp > 30))) {
    led.classList.add('led-warn');
  } else {
    led.classList.add('led-ok');
  }
}

function syncPlaybackUI() {
  DOM.btnPause.textContent = appState.paused ? '▶' : '⏸';
  DOM.btnPause.classList.toggle('is-paused', appState.paused);
  DOM.btnSpeed1x.classList.toggle('is-active', appState.speed === 1);
  DOM.btnSpeed2x.classList.toggle('is-active', appState.speed === 2);
}

function syncInterventionButtons() {
  const { shift, state, live } = appState;
  const isMBR = shift?.plant?.mode === 'mbr';
  const sviNow = Math.max(live?.svi ?? 0, state?.svi ?? 0);
  const foamNow = Math.max(live?.foam ?? 0, state?.foam ?? 0);
  const risingNow = Math.max(live?.rising ?? 0, state?.rising ?? 0);
  const tmpNow = isMBR ? Math.max(live?.tmp ?? 0, state?.tmp ?? 0) : 0;

  const needed = {
    ras_chlorine: sviNow > 150,
    skim_foam: foamNow > 55,
    boost_ras: !isMBR && risingNow > 45,
    mbr_backwash: isMBR && tmpNow > 35,
  };

  let anyAlert = false;
  document.querySelectorAll('.btn-intervention').forEach((btn) => {
    const id = btn.dataset.intervention;
    const isArmed = appState.controls.intervention === id;
    const isNeeded = Boolean(needed[id]) && !btn.hidden;
    if (isNeeded) anyAlert = true;
    btn.classList.toggle('is-armed', isArmed);
    btn.classList.toggle('is-needed', isNeeded && !isArmed);
    btn.classList.toggle('is-standby', !isNeeded && !isArmed);
  });

  if (DOM.interventionDock) {
    DOM.interventionDock.classList.toggle('is-alert', anyAlert);
    DOM.interventionDock.classList.toggle('is-calm', !anyAlert);
  }
  if (DOM.dockTitle) {
    DOM.dockTitle.textContent = anyAlert ? 'KHẨN CẤP!' : 'CAN THIỆP';
  }
}

const WORLD_ACTION_META = {
  'raise-do': { label: '⚡ Bật DO 2.0', cls: 'is-primary-action' },
  'cut-do': { label: '⬇ Hạ DO 0.6', cls: 'is-warn-action' },
  'raise-srt': { label: '⚡ Đặt SRT 6.0', cls: 'is-primary-action' },
  'dose-alk': { label: '🧪 Châm Kiềm & SRT', cls: 'is-primary-action' },
  'skip-alk': { label: '⊘ Bỏ Kiềm', cls: 'is-warn-action' },
  'open-ir': { label: '🔄 Mở IR 3.0', cls: 'is-primary-action' },
  'close-ir': { label: '⊘ Đóng IR', cls: 'is-warn-action' },
  'rescue-sludge': { label: '🚑 Cứu hộ bùn', cls: 'is-primary-action' },
  'ignore-sludge': { label: '⊘ Bỏ qua sự cố', cls: 'is-warn-action' },
  'commit-day': { label: '⏭ Chốt ngày', cls: 'is-commit-action' },
};

function syncWorldActions() {
  if (!DOM.worldActionBar) return;
  const ga = window.__GA__;
  if (!ga || typeof ga.legalActions !== 'function') return;

  const actions = ga.legalActions().filter((a) => a && a.id && a.id !== 'wait');
  const key = actions.map((a) => `${a.id}:${a.label || ''}`).join('|');
  if (key === appState.lastWorldActionsKey) return;
  appState.lastWorldActionsKey = key;

  DOM.worldActionBar.innerHTML = actions
    .map((a) => {
      const meta = WORLD_ACTION_META[a.id] || { label: a.label || a.id, cls: '' };
      return `<button type="button" class="world-action-btn ${meta.cls}" data-ga-action="${escapeHtml(a.id)}">${escapeHtml(meta.label)}</button>`;
    })
    .join('');
}

function syncUiNow() {
  syncControlInputs();
  syncPlaybackUI();
  renderKpiStrip();
  updateConsoleSubmetrics();
  syncInterventionButtons();
  updateTopbarStats();
  updateGoalBar();
  syncWorldActions();
  renderCoachState(false);
  pushRendererState();
  if (renderer && typeof renderer.renderNow === 'function') {
    renderer.renderNow();
  }
  document.body.dataset.lastUiTick = String(Math.round(performance.now()));
}

function applyControls(partial = {}) {
  const c = appState.controls;
  let triggerKey = 'controls';
  if (partial.srt != null && Number.isFinite(Number(partial.srt))) {
    c.srt = round(clamp(Number(partial.srt), 2, 20), 1);
    triggerKey = 'srt';
  }
  if (partial.doSet != null && Number.isFinite(Number(partial.doSet))) {
    c.doSet = round(clamp(Number(partial.doSet), 0.4, 5.0), 1);
    triggerKey = 'do';
  }
  if (partial.ir != null && Number.isFinite(Number(partial.ir))) {
    c.ir = appState.shift?.plant?.hasAnoxic ? round(clamp(Number(partial.ir), 0, 5.0), 1) : 0;
    triggerKey = 'ir';
  }
  if (partial.alkDose != null && Number.isFinite(Number(partial.alkDose))) {
    c.alkDose = Math.round(clamp(Number(partial.alkDose), 0, 200));
    triggerKey = 'alk';
  }
  if (partial.intervention != null) {
    c.intervention = String(partial.intervention);
    triggerKey = 'intervention';
  }

  if (appState.shift && !appState.shiftFinished) {
    appState.live = previewLiveState(
      appState.state,
      appState.controls,
      getCurrentInfluent(),
      appState.shift.plant,
      getPreviewProgress()
    );
  }
  syncUiNow();
  checkCoachProgress(triggerKey);
}

function pushRendererState() {
  if (!renderer || !appState.shift) return;
  renderer.setState({
    shift: appState.shift,
    state: appState.state,
    live: appState.live,
    controls: appState.controls,
    influent: getCurrentInfluent(),
    dayProgress: appState.dayProgress,
    paused: appState.paused || Boolean(appState.activeModalId),
    selectedHotspot: appState.selectedHotspot,
  });
}

/* ============================================================================
 * BIDIRECTIONAL CANVAS HOTSPOTS <-> CONSOLE
 * ============================================================================ */
function highlightControl(targetKey) {
  const map = {
    srt: DOM.ctrlCardSrt,
    do: DOM.ctrlCardDo,
    ir: DOM.ctrlCardIr,
    alk: DOM.ctrlCardAlk,
    dock: DOM.interventionDock,
  };

  Object.values(map).forEach((el) => el && el.classList.remove('is-highlighted'));
  const target = map[targetKey];
  if (!target) return;

  void target.offsetWidth;
  target.classList.add('is-highlighted');
  if (window.innerWidth < 900) {
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  clearTimeout(appState.highlightTimer);
  appState.highlightTimer = setTimeout(() => {
    target.classList.remove('is-highlighted');
    appState.selectedHotspot = null;
    pushRendererState();
  }, 2400);
}

function handleCanvasHotspot(hotspotId) {
  audio.unlock();
  appState.selectedHotspot = hotspotId;
  pushRendererState();

  if (hotspotId === 'microscope') {
    openModal('modal-microscope');
    return;
  }

  audio.playValve(0.55);

  switch (hotspotId) {
    case 'anoxic':
    case 'ir_pipe':
      highlightControl('ir');
      if (!appState.shift?.plant?.hasAnoxic) {
        renderer.triggerEffect('floating_text', {
          text: 'Ca này chưa có ngăn thiếu khí',
          color: '#f0a732',
          zone: 'anoxic',
        });
      }
      break;
    case 'aerobic':
    case 'blower':
      highlightControl('do');
      break;
    case 'alkali':
      highlightControl('alk');
      break;
    case 'was_valve':
      highlightControl('srt');
      break;
    case 'clarifier':
      if (appState.shift?.plant?.mode === 'mbr') {
        highlightControl('dock');
      } else {
        highlightControl('srt');
      }
      break;
    default:
      break;
  }
}

/* ============================================================================
 * MODALS (MICROSCOPE, FORMULAS, SHIFTS, LOG, RESULT)
 * ============================================================================ */
function openModal(id) {
  closeAllModals(false);
  const el = $(id);
  if (!el) return;

  el.hidden = false;
  appState.activeModalId = id;

  if (id === 'modal-microscope') {
    audio.playMicroscope(true);
    updateMicroscopeModal();
    if (microscope) {
      requestAnimationFrame(() => {
        microscope.resize();
        microscope.start();
      });
    }
  } else if (id === 'modal-formulas') {
    updateFormulasModal();
  } else if (id === 'modal-shifts') {
    renderShiftSelector();
  } else if (id === 'modal-log') {
    renderLogModal();
  }

  pushRendererState();
}

function closeAllModals(playSound = true) {
  const prev = appState.activeModalId;
  ['modal-microscope', 'modal-formulas', 'modal-shifts', 'modal-log', 'modal-result', 'modal-guide'].forEach((id) => {
    const el = $(id);
    if (el) el.hidden = true;
  });

  if (prev === 'modal-microscope') {
    if (microscope) microscope.stop();
    if (playSound) audio.playMicroscope(false);
  }

  appState.activeModalId = null;
  pushRendererState();
  if (appState.coach.active) {
    layoutCoachOverlay(false);
  }
}

function updateMicroscopeModal() {
  const live = appState.live;
  if (!live || !live.microDiagnosis) return;
  const d = live.microDiagnosis;

  if (microscope) {
    microscope.setProfile(d);
  }

  const sevMap = {
    ok: { label: 'ỔN ĐỊNH', cls: 'sev-ok' },
    warn: { label: 'CẢNH BÁO', cls: 'sev-warn' },
    danger: { label: 'NGUY CẤP', cls: 'sev-danger' },
  };
  const sev = sevMap[d.severity] || sevMap.ok;

  DOM.microBadge.textContent = sev.label;
  DOM.microBadge.className = `severity-badge ${sev.cls}`;
  DOM.microConditionTag.textContent = d.condition;
  DOM.microTitle.textContent = d.title;
  DOM.microSummary.textContent = d.summary;
  DOM.microRemedy.textContent = d.remedy;

  const isMBR = appState.shift?.plant?.mode === 'mbr';
  const metrics = [
    { k: 'SVI (mL/g)', v: `${live.svi}` },
    { k: 'Bọt mặt', v: `${live.foam}%` },
    isMBR
      ? { k: 'TMP màng', v: `${live.tmp ?? 0} kPa` }
      : { k: 'Trồi bùn N₂', v: `${live.rising}%` },
    { k: 'pH bể', v: `${live.pH.toFixed(2)}` },
    { k: 'Vorticella', v: `${Math.round(d.ciliateActivity * 100)}%` },
    { k: 'Độ trong kẽ bông', v: `${Math.round(d.clarity * 100)}%` },
  ];

  DOM.microMetricsGrid.innerHTML = metrics
    .map((m) => `<div class="micro-metric"><span class="micro-metric-k">${m.k}</span><span class="micro-metric-v">${m.v}</span></div>`)
    .join('');
}

function updateFormulasModal() {
  const live = appState.live;
  const shift = appState.shift;
  if (!live || !shift) return;
  const tgt = live.target || {};
  const isMBR = shift.plant.mode === 'mbr';

  const cells = [
    { k: 'SRT_min (AOB)', v: `${live.srtMinAOB} ngày` },
    { k: 'O₂ ròng (Ro,net)', v: `${live.Ro_net_kg} kg/d` },
    { k: 'O₂ tiết kiệm (2.86)', v: `${live.O2_credit_kg} kg/d` },
    { k: 'Kiềm tiêu thụ (7.14)', v: `${tgt.alkConsumed ?? 0} g/m³` },
    { k: 'Kiềm thu hồi (3.57)', v: `${tgt.alkRecovered ?? 0} g/m³` },
    { k: 'SDNR hiệu chỉnh', v: `${live.sdnr_adj} d⁻¹` },
    { k: 'MLVSS (X_aer)', v: `${live.X_aer} mg/L` },
    isMBR
      ? { k: 'Sinh khối màng (X_m)', v: `${live.X_m ?? 0} mg/L` }
      : { k: 'SOTR máy thổi khí', v: `${tgt.sotr_kg ?? 0} kg/d` },
  ];

  DOM.formulasLiveGrid.innerHTML = cells
    .map((c) => `<div class="tele-cell"><span class="tele-k">${c.k}</span><span class="tele-v">${c.v}</span></div>`)
    .join('');
}

function renderShiftSelector() {
  DOM.shiftList.innerHTML = appState.shifts
    .map((sh, idx) => {
      const done = appState.completedShifts.has(sh.id);
      const isCurrent = idx === appState.shiftIndex;
      const t = sh.plant.targets || {};
      const tgtParts = [`bCOD≤${t.bCOD}`, `TSS≤${t.TSS}`];
      if (t.NH4 != null) tgtParts.push(`NH₄≤${t.NH4}`);
      if (t.NO3 != null) tgtParts.push(`NO₃≤${t.NO3}`);
      if (t.tmp != null) tgtParts.push(`TMP≤${t.tmp}`);
      return `
        <button class="shift-item ${isCurrent ? 'is-current' : ''}" type="button" data-shift-idx="${idx}">
          <div class="shift-item-top">
            <span class="shift-item-code">${escapeHtml(sh.code)}</span>
            <div class="shift-item-badges">
              <span class="shift-chap-tag">${escapeHtml(sh.chapter)}</span>
              ${done ? '<span class="shift-done-tag">✓ Đã đạt</span>' : ''}
            </div>
          </div>
          <div class="shift-item-title">${escapeHtml(sh.title)}</div>
          <div class="shift-item-desc">${escapeHtml(sh.summary)}</div>
          <div class="shift-item-meta">${sh.days} ngày · Đạt ≥${sh.minCompliantDays} · Ngân sách $${sh.budget} · ${tgtParts.join(' · ')}</div>
        </button>
      `;
    })
    .join('');

  DOM.shiftList.querySelectorAll('.shift-item').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.shiftIdx);
      closeAllModals(false);
      loadShift(idx);
    });
  });
}

function renderLogModal() {
  if (appState.shiftLog.length === 0) {
    DOM.logList.innerHTML = '<p class="empty-note">Chưa có ngày nào được chốt trong ca trực này.</p>';
    return;
  }

  DOM.logList.innerHTML = [...appState.shiftLog]
    .reverse()
    .map((entry) => {
      const r = entry.result;
      const badge = r.allCompliant
        ? '<span style="color:#22c55e">ĐẠT QCVN ✓</span>'
        : '<span style="color:#e5534b">VƯỢT QCVN ✕</span>';
      const metrics = [
        `bCOD: ${r.S_eff}`,
        `TSS: ${r.TSS_eff}`,
        `NH₄: ${r.NH4_eff}`,
        `NO₃: ${r.NO3_eff}`,
        `pH: ${r.pH}`,
        `SVI: ${r.svi}`,
        r.tmp != null ? `TMP: ${r.tmp} kPa` : `Trồi: ${r.rising}%`,
        `Chi phí: $${r.dailyCost}`,
      ];
      const notesHtml = (r.notes || [])
        .map((n) => `<li>${escapeHtml(n)}</li>`)
        .join('');
      return `
        <article class="log-entry ${r.allCompliant ? '' : 'is-fail'}">
          <div class="log-entry-head">
            <span>Ngày ${entry.day} — ${escapeHtml(entry.event)}</span>
            ${badge}
          </div>
          <div class="log-metrics">${metrics.map((m) => `<span>${m}</span>`).join(' · ')}</div>
          <ul class="log-notes">${notesHtml}</ul>
        </article>
      `;
    })
    .join('');
}

/* ============================================================================
 * CONTROL HANDLERS
 * ============================================================================ */
function updateControlValue(key, rawValue) {
  const c = appState.controls;
  if (key === 'srt') {
    const prev = c.srt;
    c.srt = round(clamp(Number(rawValue), 2, 20), 1);
    if (c.srt !== prev && renderer) {
      renderer.triggerEffect('valve_turn', { dir: c.srt > prev ? 1 : -1 });
    }
    audio.playValve((c.srt - 2) / 18);
  } else if (key === 'do') {
    c.doSet = round(clamp(Number(rawValue), 0.4, 5.0), 1);
    audio.playValve((c.doSet - 0.4) / 4.6);
  } else if (key === 'ir') {
    if (!appState.shift?.plant?.hasAnoxic) return;
    c.ir = round(clamp(Number(rawValue), 0, 5.0), 1);
    audio.playValve(c.ir / 5.0);
  } else if (key === 'alk') {
    c.alkDose = Math.round(clamp(Number(rawValue), 0, 200));
    audio.playValve(c.alkDose / 200);
  }

  syncControlInputs();

  // Immediate live preview update so player sees cause & effect instantaneously
  if (appState.shift && !appState.shiftFinished) {
    appState.live = previewLiveState(
      appState.state,
      appState.controls,
      getCurrentInfluent(),
      appState.shift.plant,
      getPreviewProgress()
    );
    renderKpiStrip();
    updateConsoleSubmetrics();
    syncInterventionButtons();
    updateTopbarStats();
    updateGoalBar();
    syncWorldActions();
    pushRendererState();
    checkCoachProgress(key);
    document.body.dataset.lastUiTick = String(Math.round(performance.now()));
  }
}

function triggerIntervention(id) {
  if (!INTERVENTIONS[id] || !appState.shift || appState.shiftFinished) return;
  if (INTERVENTIONS[id].mbrOnly && appState.shift.plant.mode !== 'mbr') return;

  audio.unlock();

  // Toggle off if already armed
  if (appState.controls.intervention === id) {
    appState.controls.intervention = 'none';
    audio.playValve(0.3);
  } else {
    appState.controls.intervention = id;
    audio.playIntervention(id);

    const effectMap = {
      ras_chlorine: 'chlorine',
      skim_foam: 'skim_foam',
      boost_ras: 'boost_ras',
      mbr_backwash: 'mbr_backwash',
    };
    if (renderer && effectMap[id]) {
      renderer.triggerEffect(effectMap[id]);
    }
  }

  syncInterventionButtons();

  appState.live = previewLiveState(
    appState.state,
    appState.controls,
    getCurrentInfluent(),
    appState.shift.plant,
    getPreviewProgress()
  );
  renderKpiStrip();
  updateConsoleSubmetrics();
  syncInterventionButtons();
  updateTopbarStats();
  updateGoalBar();
  syncWorldActions();
  pushRendererState();
  document.body.dataset.lastUiTick = String(Math.round(performance.now()));
}

/* ============================================================================
 * ACTIVE SHIFT REAL-TIME LOOP (60fps RAF)
 * ============================================================================ */
function startShiftLoop() {
  appState.lastFrameTime = performance.now();

  const tick = (now) => {
    const dt = Math.min(0.05, Math.max(0.001, (now - appState.lastFrameTime) / 1000));
    appState.lastFrameTime = now;

    const { shift, state } = appState;
    if (shift && state && !appState.shiftFinished) {
      const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
      const modalOpen = Boolean(appState.activeModalId);
      const running = !appState.paused && !modalOpen && !reducedMotion && state.day < shift.days;

      if (running) {
        appState.dayProgress += (dt * appState.speed) / DAY_DURATION_SEC;
        appState.sparkAccum += dt * appState.speed;
      }

      const inf = getCurrentInfluent();
      appState.live = previewLiveState(
        state,
        appState.controls,
        inf,
        shift.plant,
        getPreviewProgress()
      );

      if (running && appState.sparkAccum >= SPARK_SAMPLE_INTERVAL) {
        appState.sparkAccum = 0;
        recordSparkSample(appState.live);
      }

      // Compute alarm level for audio ambience
      const live = appState.live;
      const inAlarm = Boolean(live && (!live.allCompliant || live.svi > 155 || live.foam > 60 || live.rising > 50 || (live.tmp != null && live.tmp > 35)));
      if (inAlarm && !appState.lastAlarmFlag && running && appState.dayProgress > 0.25) {
        audio.playAlarm();
        renderer.triggerEffect('alarm');
      }
      appState.lastAlarmFlag = inAlarm;

      audio.updateAmbience({
        doSet: appState.controls.doSet,
        paused: appState.paused || modalOpen,
        alarmLevel: inAlarm ? 0.85 : 0,
        active: state.day < shift.days,
      });

      pushRendererState();

      // Throttled DOM HUD updates (~10 Hz)
      appState.hudAccum += dt;
      if (appState.hudAccum >= HUD_REFRESH_INTERVAL) {
        appState.hudAccum = 0;
        updateTopbarStats();
        renderKpiStrip();
        updateConsoleSubmetrics();
        syncInterventionButtons();
        updateGoalBar();
        if (appState.coach.active && !appState.activeModalId) {
          layoutCoachOverlay(false);
        }
        if (appState.activeModalId === 'modal-microscope') {
          updateMicroscopeModal();
        }
      }

      if (running && appState.dayProgress >= 1) {
        commitCurrentDay();
      }
    }

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

/* ============================================================================
 * EVENT BINDINGS & BOOTSTRAP
 * ============================================================================ */
function bindEvents() {
  // Unlock WebAudio on first user gesture
  const unlockOnce = () => {
    audio.unlock();
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('keydown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });
  window.addEventListener('keydown', unlockOnce, { passive: true });

  // Topbar buttons
  DOM.btnShifts.addEventListener('click', () => openModal('modal-shifts'));
  DOM.btnMicroscope.addEventListener('click', () => openModal('modal-microscope'));
  DOM.btnFormulas.addEventListener('click', () => openModal('modal-formulas'));
  DOM.btnLog.addEventListener('click', () => openModal('modal-log'));

  DOM.btnPause.addEventListener('click', () => {
    if (appState.shiftFinished) return;
    DOM.btnPause.dataset.lastAction = 'wait';
    if (appState.coach.active && appState.paused) {
      if (appState.coach.mode === 'ca1' && appState.coach.stepIndex === 2) {
        checkCoachProgress('play');
        syncUiNow();
        return;
      }
      if (appState.coach.mode !== 'ca1') {
        checkCoachProgress('play');
        syncUiNow();
        return;
      }
    }
    appState.paused = !appState.paused;
    audio.playValve(appState.paused ? 0.25 : 0.75);
    syncUiNow();
  });

  if (DOM.btnWait) {
    DOM.btnWait.addEventListener('click', () => {
      audio.unlock();
      appState.actionFeedbackSeq += 1;
      const fb = `⏳ Chờ #${appState.actionFeedbackSeq}`;
      appState.lastActionFeedbackText = fb;
      DOM.btnWait.dataset.lastAction = 'wait';
      DOM.btnWait.setAttribute('aria-pressed', DOM.btnWait.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      if (DOM.goalStatusPill) {
        DOM.goalStatusPill.textContent = fb;
      }
      if (window.__GA__ && typeof window.__GA__.step === 'function') {
        window.__GA__.step('wait');
      } else {
        commitCurrentDay();
      }
      appState.lastActionFeedbackText = fb;
      if (renderer) {
        renderer.recordAction?.('wait');
        renderer.triggerEffect('floating_text', { text: '⏳ Chờ ngày', color: '#9cb4c3', zone: 'aerobic' });
        renderer.renderNow?.();
      }
      syncUiNow();
      if (DOM.goalStatusPill) {
        DOM.goalStatusPill.textContent = fb;
      }
    });
  }

  // In-world hotspot action bar (instant synchronous <100ms response)
  if (DOM.worldActionBar) {
    DOM.worldActionBar.addEventListener('click', (e) => {
      const btn = e.target.closest('.world-action-btn[data-ga-action]');
      if (!btn) return;
      const actionId = btn.dataset.gaAction;
      if (!actionId) return;
      audio.unlock();
      appState.actionFeedbackSeq += 1;
      const meta = WORLD_ACTION_META[actionId];
      const fb = `${meta ? meta.label : actionId} #${appState.actionFeedbackSeq}`;
      appState.lastActionFeedbackText = fb;
      DOM.worldActionBar.dataset.lastAction = actionId;
      btn.setAttribute('aria-pressed', btn.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      btn.classList.toggle('is-flash-pulse');
      if (DOM.goalStatusPill) {
        DOM.goalStatusPill.textContent = fb;
      }
      if (window.__GA__ && typeof window.__GA__.step === 'function') {
        window.__GA__.step(actionId);
      } else if (actionId === 'raise-do') {
        updateControlValue('do', 2.0);
      } else if (actionId === 'raise-srt') {
        updateControlValue('srt', 6.0);
      } else if (actionId === 'commit-day') {
        commitCurrentDay();
      }
      appState.lastActionFeedbackText = fb;
      if (renderer) {
        renderer.recordAction?.(actionId);
        renderer.triggerEffect('floating_text', {
          text: meta ? meta.label : actionId,
          color: meta?.cls === 'is-warn-action' ? '#f0a732' : '#2ec4a6',
          zone: 'aerobic',
        });
        renderer.renderNow?.();
      }
      audio.playValve(0.6);
      syncUiNow();
      if (DOM.goalStatusPill) {
        DOM.goalStatusPill.textContent = fb;
      }
    });
  }

  DOM.btnSpeed1x.addEventListener('click', () => {
    appState.speed = 1;
    appState.paused = false;
    audio.playValve(0.45);
    syncPlaybackUI();
  });

  DOM.btnSpeed2x.addEventListener('click', () => {
    appState.speed = 2;
    appState.paused = false;
    audio.playValve(0.8);
    syncPlaybackUI();
  });

  DOM.btnCommitDay.addEventListener('click', () => {
    audio.unlock();
    commitCurrentDay();
  });

  DOM.btnAudio.addEventListener('click', () => {
    audio.unlock();
    const nextMuted = !audio.isMuted();
    audio.setMuted(nextMuted);
    DOM.btnAudio.textContent = nextMuted ? '🔇' : '🔊';
  });

  DOM.btnReset.addEventListener('click', () => {
    audio.playValve(0.5);
    closeAllModals(false);
    if (window.__GA__ && typeof window.__GA__.reset === 'function') {
      window.__GA__.reset();
    } else {
      loadShift(appState.shiftIndex);
    }
    syncUiNow();
  });

  // Radio collapse toggle
  DOM.btnRadioToggle.addEventListener('click', () => {
    const collapsed = DOM.radioToast.classList.toggle('is-collapsed');
    DOM.btnRadioToggle.textContent = collapsed ? '+' : '−';
  });

  // Hint toggle
  DOM.btnHint.addEventListener('click', () => {
    DOM.hintPopover.hidden = !DOM.hintPopover.hidden;
    audio.playValve(0.6);
  });
  DOM.btnHintClose.addEventListener('click', () => {
    DOM.hintPopover.hidden = true;
  });

  // Sliders
  DOM.sliderSrt.addEventListener('input', (e) => updateControlValue('srt', e.target.value));
  DOM.sliderDo.addEventListener('input', (e) => updateControlValue('do', e.target.value));
  DOM.sliderIr.addEventListener('input', (e) => updateControlValue('ir', e.target.value));
  DOM.sliderAlk.addEventListener('input', (e) => updateControlValue('alk', e.target.value));

  // One-tap accessible coach quick-set buttons (WCAG 2.5.7 + Game-Anything data-ga-action)
  if (DOM.btnQuickDo) {
    DOM.btnQuickDo.addEventListener('click', () => {
      audio.unlock();
      updateControlValue('do', 2.0);
    });
  }
  if (DOM.btnQuickSrt) {
    DOM.btnQuickSrt.addEventListener('click', () => {
      audio.unlock();
      updateControlValue('srt', 6.0);
    });
  }

  // Stepper (- / +) buttons
  document.querySelectorAll('.step-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.stepTarget;
      const delta = Number(btn.dataset.delta);
      const curr = target === 'srt'
        ? appState.controls.srt
        : target === 'do'
        ? appState.controls.doSet
        : target === 'ir'
        ? appState.controls.ir
        : appState.controls.alkDose;
      updateControlValue(target, curr + delta);
    });
  });

  // Emergency Interventions
  document.querySelectorAll('.btn-intervention').forEach((btn) => {
    btn.addEventListener('click', () => {
      triggerIntervention(btn.dataset.intervention);
    });
  });

  // Topbar Guide -> Interactive In-Scene Coach (replayable anytime)
  if (DOM.btnGuide) {
    DOM.btnGuide.addEventListener('click', () => {
      audio.unlock();
      closeAllModals(false);
      if (appState.shiftIndex === 0) {
        loadShift(0, { startCoach: true });
      } else {
        startInteractiveCoach('shift');
      }
    });
  }
  if (DOM.btnCoachSkip) {
    DOM.btnCoachSkip.addEventListener('click', () => {
      audio.unlock();
      audio.playValve(0.4);
      finishInteractiveCoach({ unpause: true });
    });
  }
  if (DOM.btnCoachReplayCa1) {
    DOM.btnCoachReplayCa1.addEventListener('click', () => {
      audio.unlock();
      loadShift(0, { startCoach: true });
    });
  }
  if (DOM.btnCoachSummary) {
    DOM.btnCoachSummary.addEventListener('click', () => {
      audio.unlock();
      openModal('modal-guide');
    });
  }
  if (DOM.btnGuideStart) {
    DOM.btnGuideStart.addEventListener('click', () => {
      audio.unlock();
      try { localStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch {}
      closeAllModals(false);
    });
  }

  // Modal close buttons & backdrop click
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeAllModals(true));
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && backdrop.id !== 'modal-result') {
        closeAllModals(true);
      }
    });
  });

  // Result modal actions
  DOM.btnResultReplay.addEventListener('click', () => {
    closeAllModals(false);
    if (window.__GA__ && typeof window.__GA__.reset === 'function') {
      window.__GA__.reset();
    } else {
      loadShift(appState.shiftIndex);
    }
    syncUiNow();
  });

  DOM.btnResultNext.addEventListener('click', () => {
    closeAllModals(false);
    loadShift(appState.shiftIndex + 1);
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    if (e.key === 'Escape' && appState.activeModalId) {
      closeAllModals(true);
      return;
    }
    if (e.code === 'Space' && !appState.activeModalId && !appState.shiftFinished) {
      e.preventDefault();
      appState.paused = !appState.paused;
      syncPlaybackUI();
      pushRendererState();
    } else if ((e.key === 'm' || e.key === 'M') && !appState.shiftFinished) {
      if (appState.activeModalId === 'modal-microscope') {
        closeAllModals(true);
      } else {
        openModal('modal-microscope');
      }
    } else if (e.key === 'h' || e.key === 'H') {
      closeAllModals(false);
      if (appState.shiftIndex === 0) {
        loadShift(0, { startCoach: true });
      } else {
        startInteractiveCoach('shift');
      }
    } else if (e.key === '1' && !appState.activeModalId) {
      appState.speed = 1;
      syncPlaybackUI();
    } else if (e.key === '2' && !appState.activeModalId) {
      appState.speed = 2;
      syncPlaybackUI();
    }
  });

  // Responsive canvas & spotlight coach resize/scroll
  const onResize = () => {
    if (renderer) renderer.resize();
    if (microscope && appState.activeModalId === 'modal-microscope') {
      microscope.resize();
    }
    if (appState.coach.active) {
      layoutCoachOverlay(false);
    }
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('scroll', () => {
    if (appState.coach.active) layoutCoachOverlay(false);
  }, { passive: true });
  if (typeof ResizeObserver !== 'undefined' && DOM.plantCanvas?.parentElement) {
    const ro = new ResizeObserver(() => {
      if (renderer) renderer.resize();
      if (appState.coach.active) layoutCoachOverlay(false);
    });
    ro.observe(DOM.plantCanvas.parentElement);
  }
}

/* ============================================================================
 * GAME-ANYTHING HARNESS ADAPTER (window.__GA__ v1 via ./ga-adapter.js)
 * ============================================================================ */
function exposeGameAnythingApi() {
  window.__GA__ = createGaAdapter({
    getShifts: () => appState.shifts,
    getAppState: () => appState,
    loadShift: (shiftIndex, opts = {}) => loadShift(shiftIndex, opts),
    applyControls,
    advanceDay: (opts = {}) => commitCurrentDay(opts),
    commitSilentDay: () => commitCurrentDay({ suppressResultModal: true }),
    syncUiNow,
    closeAllModals: (playSound = false) => closeAllModals(playSound),
    finishCoach: (opts = {}) => finishInteractiveCoach(opts),
    startCoach: (mode = 'ca1') => startInteractiveCoach(mode),
    onCampaignEnd: (info) => {
      const victory = info?.status === 'won';
      appState.shiftFinished = true;
      appState.paused = true;
      syncPlaybackUI();
      DOM.resultBanner.classList.toggle('is-fail', !victory);
      DOM.resultBadge.textContent = victory ? 'ĐẠT CHUẨN QCVN ✓' : 'KHÔNG ĐẠT QCVN ✕';
      DOM.resultTitle.textContent = victory ? 'Hoàn thành chiến dịch 6 ca!' : 'Sự cố vi phạm chuẩn QCVN!';
      DOM.resultSubtitle.textContent = info?.beatId || '';
      DOM.resultStats.innerHTML = `
        <div class="res-stat"><span class="res-stat-k">Ngày hoàn thành</span><span class="res-stat-v">${info?.daysCompleted ?? 0}</span></div>
        <div class="res-stat"><span class="res-stat-k">Số lần vi phạm</span><span class="res-stat-v">${info?.strikes ?? 0}/${info?.maxStrikes ?? 4}</span></div>
        <div class="res-stat"><span class="res-stat-k">Tổng chi phí</span><span class="res-stat-v">$${info?.totalCost ?? 0}</span></div>
      `;
      DOM.resultAnalysis.textContent = info?.reason || (victory ? 'Hoàn thành đạt chuẩn QCVN.' : 'Vượt quá giới hạn ngày vi phạm QCVN.');
      DOM.btnResultNext.hidden = true;
      openModal('modal-result');
    },
  });
  window.__GA_LIFE__ = () => ({
    actors: renderer && typeof renderer.getStageActors === 'function' ? renderer.getStageActors() : [],
  });
  window.__GA_READY__ = true;
}

async function init() {
  renderer = new PlantRenderer(DOM.plantCanvas, handleCanvasHotspot);
  microscope = new MicroscopeView(DOM.microscopeCanvas);

  bindEvents();

  try {
    let resp = await fetch('./data/shifts.json');
    if (!resp.ok) {
      resp = await fetch('../design/levels.json');
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const loaded = await resp.json();
    if (!Array.isArray(loaded)) throw new Error('shifts data is not an array');
    appState.shifts = loaded;
  } catch (err) {
    console.error('Failed to load shifts.json:', err);
    DOM.shiftTitle.textContent = 'Lỗi tải dữ liệu ca trực';
    return;
  }

  // Launch directly into CA 01 Day 1 with the non-blocking In-Scene Spotlight Coach on first visit!
  let seenGuide = false;
  try { seenGuide = localStorage.getItem(GUIDE_SEEN_KEY) === '1'; } catch {}
  loadShift(0, { startCoach: !seenGuide });

  exposeGameAnythingApi();
  syncWorldActions();
  if (appState.coach.active) {
    renderCoachState(false);
  }
  renderer.start();
  startShiftLoop();
}

init();
