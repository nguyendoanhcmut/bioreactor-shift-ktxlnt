/**
 * Ca Trực Bể Sinh Học — Game-Anything v1 Campaign & Knowledge Adapter (window.__GA__)
 *
 * Bridges the 6-beat KTXLNT Ch05–Ch07 curriculum (K1..K4) with pure physics from rules.js
 * and optional live SCADA UI hooks from main.js.
 */

import {
  simulateDay,
  previewLiveState,
  clamp,
  round,
} from './rules.js';

export const CAMPAIGN_BEATS = Object.freeze([
  Object.freeze({ id: 'ca01-cmas',    turn: 0, pressure: 0.20, shiftIndex: 0, daysPerBeat: 3, rules: ['K1'] }),
  Object.freeze({ id: 'ca02-nitrif',  turn: 1, pressure: 0.35, shiftIndex: 1, daysPerBeat: 3, rules: ['K1', 'K2'] }),
  Object.freeze({ id: 'ca03-cold',    turn: 2, pressure: 0.55, shiftIndex: 2, daysPerBeat: 3, rules: ['K1', 'K2'] }),
  Object.freeze({ id: 'ca04-anoxic',  turn: 3, pressure: 0.70, shiftIndex: 3, daysPerBeat: 3, rules: ['K2', 'K3'] }),
  Object.freeze({ id: 'ca05-trouble', turn: 4, pressure: 0.85, shiftIndex: 4, daysPerBeat: 3, rules: ['K1', 'K4'] }),
  Object.freeze({ id: 'ca06-climax',  turn: 5, pressure: 1.00, shiftIndex: 5, daysPerBeat: 3, rules: ['K1', 'K2', 'K3', 'K4'] }),
]);

const TOTAL_CAMPAIGN_DAYS = CAMPAIGN_BEATS.reduce((sum, b) => sum + b.daysPerBeat, 0); // 18
const MAX_STRIKES = 4; // Beat 0 has 3 days -> 0% careless death in opening teach beat, 100% loss by Beat 1+
const MAX_EVENTS = 6;

function normalizeActionId(action) {
  if (typeof action === 'string') return action;
  if (action && typeof action.id === 'string') return action.id;
  return '';
}

function clonePlain(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function makeInitialSimState(shift) {
  const init = shift?.initialState || {};
  return {
    day: 0,
    compliantDays: 0,
    totalCost: 0,
    pH: Number(init.pH ?? 7.1),
    svi: Number(init.svi ?? 105),
    foam: Number(init.foam ?? 10),
    rising: Number(init.rising ?? 0),
    tmp: init.tmp != null ? Number(init.tmp) : null,
    S_eff: 18.0,
    TSS_eff: 18.0,
    NH4_eff: shift?.plant?.targets?.NH4 != null ? 4.5 : 10.0,
    NO3_eff: shift?.plant?.hasAnoxic ? 12.0 : 18.0,
    alkRem: Number(shift?.schedule?.[0]?.alkIn ?? 160),
    X_aer: 2800,
    Ro_net_kg: 1200,
    O2_credit_kg: 0,
    srtMinAOB: 2.5,
    dN_denit: 0,
    sdnr_adj: 0.12,
    dailyCost: 0,
    allCompliant: false,
    aobWashout: false,
    checks: {},
    notes: [],
  };
}

function makeDefaultControls(shift) {
  const c = shift?.defaultControls || {};
  return {
    srt: Number(c.srt ?? 4),
    doSet: Number(c.doSet ?? 1.5),
    ir: Number(c.ir ?? 0),
    alkDose: Number(c.alkDose ?? 0),
    intervention: String(c.intervention ?? 'none'),
  };
}

function getBeatInfluent(shift, dayInBeat) {
  const schedule = shift?.schedule || [];
  if (!schedule.length) {
    return { day: 1, Q: 10000, bCOD: 260, TKN: 25, alkIn: 180, temp: 20, grease: 5, nbVSS: 22 };
  }
  const idx = clamp(dayInBeat, 0, schedule.length - 1);
  return schedule[idx];
}

function expectedInterventionFor(beatIndex, dayInBeat) {
  if (beatIndex === 4) {
    if (dayInBeat === 0) return 'ras_chlorine';
    if (dayInBeat === 1) return 'skim_foam';
    return 'none';
  }
  if (beatIndex === 5) {
    if (dayInBeat === 0) return 'boost_ras';
    return 'none';
  }
  return 'none';
}

function isBeatTuned(beatIndex, dayInBeat, controls) {
  if (beatIndex === 0) {
    return controls.doSet >= 1.8 && controls.srt >= 5.0;
  }
  if (beatIndex === 1) {
    return controls.srt >= 8.5 && controls.doSet >= 2.0 && controls.alkDose >= 170;
  }
  if (beatIndex === 2) {
    return controls.srt >= 11.5 && controls.doSet >= 2.4 && controls.alkDose >= 125;
  }
  if (beatIndex === 3) {
    return controls.ir >= 2.5 && controls.doSet >= 2.0 && controls.doSet <= 2.6 && controls.alkDose >= 85;
  }
  if (beatIndex === 4) {
    const expInt = expectedInterventionFor(4, dayInBeat);
    return (
      controls.srt >= 8.0 &&
      controls.srt <= 11.0 &&
      controls.doSet >= 2.2 &&
      controls.ir >= 2.0 &&
      controls.alkDose >= 75 &&
      controls.intervention === expInt
    );
  }
  if (beatIndex === 5) {
    const expInt = expectedInterventionFor(5, dayInBeat);
    return (
      controls.srt >= 9.0 &&
      controls.doSet >= 2.2 &&
      controls.ir >= 3.0 &&
      controls.alkDose >= 110 &&
      controls.intervention === expInt
    );
  }
  return false;
}

function tuningReadiness(beatIndex, dayInBeat, controls) {
  if (beatIndex === 0) {
    const doOk = controls.doSet >= 1.8 ? 0.5 : 0;
    const srtOk = controls.srt >= 5.0 ? 0.5 : 0;
    return doOk + srtOk;
  }
  return isBeatTuned(beatIndex, dayInBeat, controls) ? 1.0 : 0.0;
}

/**
 * Create the Game-Anything v1 adapter object for `window.__GA__`.
 * @param {object} deps - Hooks provided by main.js (all optional for headless testing)
 */
export function createGaAdapter(deps = {}) {
  let silentDepth = 0;

  let campaign = {
    seed: 1,
    beatIndex: 0,
    dayInBeat: 0,
    daysCompleted: 0,
    compliantDays: 0,
    strikes: 0,
    maxStrikes: MAX_STRIKES,
    totalCost: 0,
    status: 'playing', // 'playing' | 'won' | 'lost'
    simState: null,
    controls: { srt: 2.5, doSet: 0.7, ir: 0, alkDose: 0, intervention: 'none' },
    events: [],
  };

  function getShifts() {
    const list = typeof deps.getShifts === 'function' ? deps.getShifts() : null;
    if (Array.isArray(list) && list.length >= CAMPAIGN_BEATS.length) return list;
    const app = typeof deps.getAppState === 'function' ? deps.getAppState() : null;
    if (app && Array.isArray(app.shifts) && app.shifts.length >= CAMPAIGN_BEATS.length) {
      return app.shifts;
    }
    return [];
  }

  function currentBeat() {
    const idx = clamp(campaign.beatIndex, 0, CAMPAIGN_BEATS.length - 1);
    return CAMPAIGN_BEATS[idx];
  }

  function currentShift() {
    const shifts = getShifts();
    const beat = currentBeat();
    return shifts[beat.shiftIndex] || shifts[0] || null;
  }

  function pushEvent(msg) {
    campaign.events.push(String(msg));
    if (campaign.events.length > MAX_EVENTS) {
      campaign.events = campaign.events.slice(-MAX_EVENTS);
    }
  }

  function syncAppFromCampaign(opts = {}) {
    if (silentDepth > 0) return;
    const app = typeof deps.getAppState === 'function' ? deps.getAppState() : null;
    const shift = currentShift();
    if (!app || !shift) {
      deps.syncUiNow?.();
      return;
    }

    const beat = currentBeat();
    if (opts.reloadShift && typeof deps.loadShift === 'function') {
      deps.loadShift(beat.shiftIndex, { startCoach: Boolean(opts.startCoach) });
    } else if (app.shiftIndex !== beat.shiftIndex && typeof deps.loadShift === 'function') {
      deps.loadShift(beat.shiftIndex, { startCoach: false });
    }

    app.shiftIndex = beat.shiftIndex;
    app.shift = shift;
    app.state = clonePlain(campaign.simState);
    app.controls = { ...campaign.controls };
    app.dayProgress = 0;
    app.shiftFinished = campaign.status !== 'playing';

    const influent = getBeatInfluent(shift, campaign.dayInBeat);
    app.live = previewLiveState(app.state, app.controls, influent, shift.plant, 0.85);

    if (typeof deps.applyControls === 'function' && opts.appliedPartial) {
      deps.applyControls(opts.appliedPartial);
    } else {
      deps.syncUiNow?.();
    }
  }

  function initBeatState(beatIndex) {
    const beat = CAMPAIGN_BEATS[clamp(beatIndex, 0, CAMPAIGN_BEATS.length - 1)];
    const shifts = getShifts();
    const shift = shifts[beat.shiftIndex] || shifts[0];
    campaign.beatIndex = beat.turn;
    campaign.dayInBeat = 0;
    campaign.simState = makeInitialSimState(shift);
    campaign.controls = makeDefaultControls(shift);
  }

  function resetCampaign(seed = 1, opts = {}) {
    const numericSeed = Number.isFinite(Number(seed)) ? (Number(seed) >>> 0) : 1;
    campaign = {
      seed: numericSeed,
      beatIndex: 0,
      dayInBeat: 0,
      daysCompleted: 0,
      compliantDays: 0,
      strikes: 0,
      maxStrikes: MAX_STRIKES,
      totalCost: 0,
      status: 'playing',
      simState: null,
      controls: { srt: 2.5, doSet: 0.7, ir: 0, alkDose: 0, intervention: 'none' },
      events: ['start:ca01-cmas'],
    };
    initBeatState(0);

    if (silentDepth === 0) {
      deps.closeAllModals?.(false);
      syncAppFromCampaign({
        reloadShift: true,
        startCoach: Boolean(opts.startCoach),
      });
    }
    return buildState();
  }

  function runCampaignDay(sourceActionId) {
    const beat = currentBeat();
    const shift = currentShift();
    if (!shift) return;

    const influent = getBeatInfluent(shift, campaign.dayInBeat);
    const nextSim = simulateDay(campaign.simState, campaign.controls, influent, shift.plant);

    // Beat 0 (K1) enforces both DO >= 1.5 (preventing SVI > 150 bulking) and SRT >= 4.5 (preventing washout)
    const beat0K1Fail =
      beat.turn === 0 &&
      (campaign.controls.doSet < 1.5 || nextSim.svi > 150 || campaign.controls.srt < 4.5);
    const dayCompliant = Boolean(nextSim.allCompliant) && !beat0K1Fail;

    campaign.simState = nextSim;
    campaign.daysCompleted += 1;
    campaign.dayInBeat += 1;
    campaign.totalCost = round(campaign.totalCost + Number(nextSim.dailyCost || 0), 0);

    if (dayCompliant) {
      campaign.compliantDays += 1;
      pushEvent(`${beat.id}:d${campaign.dayInBeat}:ok:${sourceActionId}`);
    } else {
      campaign.strikes += 1;
      pushEvent(`${beat.id}:d${campaign.dayInBeat}:strike${campaign.strikes}:${sourceActionId}`);
    }

    // Interventions are single-day actions
    campaign.controls = { ...campaign.controls, intervention: 'none' };
    if (silentDepth === 0) {
      deps.finishCoach?.({ unpause: false });
    }

    if (campaign.strikes >= campaign.maxStrikes) {
      campaign.status = 'lost';
      pushEvent(`lost:${beat.id}:strikes=${campaign.strikes}`);
      syncAppFromCampaign();
      if (silentDepth === 0) {
        deps.onCampaignEnd?.({
          status: 'lost',
          beatId: beat.id,
          strikes: campaign.strikes,
          maxStrikes: campaign.maxStrikes,
          daysCompleted: campaign.daysCompleted,
          totalCost: campaign.totalCost,
          reason: nextSim.notes?.[0] || `Vượt giới hạn ${campaign.maxStrikes} ngày không đạt QCVN (SVI=${nextSim.svi}, pH=${nextSim.pH}).`,
        });
      }
      return;
    }

    if (campaign.dayInBeat >= beat.daysPerBeat) {
      if (campaign.beatIndex + 1 >= CAMPAIGN_BEATS.length) {
        campaign.status = 'won';
        pushEvent(`won:days=${campaign.daysCompleted}:strikes=${campaign.strikes}`);
        syncAppFromCampaign();
        if (silentDepth === 0) {
          deps.onCampaignEnd?.({
            status: 'won',
            beatId: beat.id,
            strikes: campaign.strikes,
            maxStrikes: campaign.maxStrikes,
            daysCompleted: campaign.daysCompleted,
            totalCost: campaign.totalCost,
            reason: `Hoàn tất 6 ca trực KTXLNT đạt QCVN (${campaign.compliantDays}/${campaign.daysCompleted} ngày đạt chuẩn).`,
          });
        }
        return;
      }
      const nextBeatIdx = campaign.beatIndex + 1;
      initBeatState(nextBeatIdx);
      pushEvent(`enter:${CAMPAIGN_BEATS[nextBeatIdx].id}`);
      syncAppFromCampaign({ reloadShift: true, startCoach: false });
      return;
    }

    syncAppFromCampaign();
  }

  function applyPartialAndSync(partial, eventTag) {
    campaign.controls = {
      ...campaign.controls,
      ...partial,
    };
    pushEvent(`${currentBeat().id}:${eventTag}`);
    syncAppFromCampaign({ appliedPartial: partial });
  }

  function buildState() {
    const beat = currentBeat();
    const shift = currentShift();
    const s = campaign.simState || makeInitialSimState(shift);
    return {
      turn: beat.turn,
      pressure: beat.pressure,
      beatId: beat.id,
      shiftId: shift?.id ?? `shift-${beat.shiftIndex + 1}`,
      day: campaign.dayInBeat,
      daysCompleted: campaign.daysCompleted,
      strikes: campaign.strikes,
      maxStrikes: campaign.maxStrikes,
      compliantDays: campaign.compliantDays,
      totalCost: round(Number(campaign.totalCost || 0), 0),
      svi: round(Number(s.svi ?? 105), 0),
      pH: round(Number(s.pH ?? 7.1), 2),
      S_eff: round(Number(s.S_eff ?? 18), 1),
      TSS_eff: round(Number(s.TSS_eff ?? 18), 1),
      NH4_eff: round(Number(s.NH4_eff ?? 4.5), 1),
      NO3_eff: round(Number(s.NO3_eff ?? 12), 1),
      controls: {
        srt: round(Number(campaign.controls.srt), 1),
        doSet: round(Number(campaign.controls.doSet), 2),
        ir: round(Number(campaign.controls.ir), 2),
        alkDose: round(Number(campaign.controls.alkDose), 0),
        intervention: String(campaign.controls.intervention || 'none'),
      },
      events: [...campaign.events],
    };
  }

  function computeProgress() {
    if (campaign.status === 'won') return 1;
    if (campaign.status === 'lost') return 0;
    const dayFrac = campaign.compliantDays / TOTAL_CAMPAIGN_DAYS;
    const tuneFrac = tuningReadiness(campaign.beatIndex, campaign.dayInBeat, campaign.controls) * 0.04;
    const strikePenalty = campaign.strikes * 0.14;
    return round(clamp(dayFrac + tuneFrac - strikePenalty, 0, 0.99), 4);
  }

  function getLegalActions() {
    if (campaign.status !== 'playing') return [];
    const beatIdx = campaign.beatIndex;
    const c = campaign.controls;
    const waitAction = { id: 'wait', idle: true, label: 'Chờ ca trực' };
    const commitAction = { id: 'commit-day', label: 'Chốt ngày' };

    if (beatIdx === 0) {
      if (c.doSet < 1.8) {
        return [
          { id: 'raise-do', label: 'Bật DO 2.0 mg/L' },
          { id: 'cut-do', label: 'Hạ DO 0.6 mg/L' },
          commitAction,
          waitAction,
        ];
      }
      if (c.srt < 5.0) {
        return [
          { id: 'raise-srt', label: 'Đặt SRT 6.0 ngày' },
          { id: 'cut-do', label: 'Hạ DO 0.6 mg/L' },
          commitAction,
          waitAction,
        ];
      }
      return [
        commitAction,
        { id: 'cut-do', label: 'Hạ DO 0.6 mg/L' },
        waitAction,
      ];
    }

    if (beatIdx === 1 || beatIdx === 2) {
      const tuned = isBeatTuned(beatIdx, campaign.dayInBeat, c);
      if (!tuned) {
        return [
          { id: 'dose-alk', label: 'Châm Kiềm & SRT' },
          { id: 'skip-alk', label: 'Bỏ Kiềm & Hạ SRT' },
          commitAction,
          waitAction,
        ];
      }
      return [
        commitAction,
        { id: 'skip-alk', label: 'Bỏ Kiềm & Hạ SRT' },
        waitAction,
      ];
    }

    if (beatIdx === 3) {
      const tuned = isBeatTuned(3, campaign.dayInBeat, c);
      if (!tuned) {
        return [
          { id: 'open-ir', label: 'Mở IR 3.0 & Kiềm' },
          { id: 'close-ir', label: 'Đóng IR & Bỏ Kiềm' },
          commitAction,
          waitAction,
        ];
      }
      return [
        commitAction,
        { id: 'close-ir', label: 'Đóng IR & Bỏ Kiềm' },
        waitAction,
      ];
    }

    // Beat 4 (ca05-trouble) & Beat 5 (ca06-climax)
    const tuned = isBeatTuned(beatIdx, campaign.dayInBeat, c);
    if (!tuned) {
      return [
        { id: 'rescue-sludge', label: 'Cứu hộ bùn' },
        { id: 'ignore-sludge', label: 'Bỏ qua sự cố' },
        commitAction,
        waitAction,
      ];
    }
    return [
      commitAction,
      { id: 'ignore-sludge', label: 'Bỏ qua sự cố' },
      waitAction,
    ];
  }

  function getActionTags(action) {
    const id = normalizeActionId(action);
    switch (id) {
      case 'raise-do':
      case 'raise-srt':
        return ['K1:follow'];
      case 'cut-do':
        return ['K1:violate'];
      case 'dose-alk':
        return ['K2:follow', 'K1:follow'];
      case 'skip-alk':
        return ['K2:violate', 'K1:violate'];
      case 'open-ir':
        return ['K3:follow'];
      case 'close-ir':
        return ['K3:violate'];
      case 'rescue-sludge':
        return campaign.beatIndex === 5 ? ['K4:follow', 'K3:follow'] : ['K4:follow'];
      case 'ignore-sludge':
        return campaign.beatIndex === 5
          ? ['K4:violate', 'K3:violate', 'K1:violate']
          : ['K4:violate', 'K1:violate'];
      case 'commit-day':
        return ['advance'];
      case 'wait':
        return ['idle'];
      default:
        return [];
    }
  }

  function stepAction(action) {
    if (campaign.status !== 'playing') return buildState();
    const id = normalizeActionId(action);
    const beatIdx = campaign.beatIndex;

    switch (id) {
      case 'raise-do':
        applyPartialAndSync({ doSet: 2.0 }, 'raise-do');
        break;
      case 'raise-srt':
        applyPartialAndSync({ srt: 6.0 }, 'raise-srt');
        break;
      case 'cut-do':
        campaign.controls = { ...campaign.controls, doSet: 0.6 };
        runCampaignDay('cut-do');
        break;
      case 'dose-alk':
        if (beatIdx === 2) {
          applyPartialAndSync({ srt: 12, doSet: 2.5, alkDose: 130 }, 'dose-alk');
        } else {
          applyPartialAndSync({ srt: 9, doSet: 2.2, alkDose: 180 }, 'dose-alk');
        }
        break;
      case 'skip-alk':
        campaign.controls = { ...campaign.controls, srt: 3.2, alkDose: 0 };
        runCampaignDay('skip-alk');
        break;
      case 'open-ir':
        applyPartialAndSync({ srt: 10, doSet: 2.2, ir: 3.0, alkDose: 90 }, 'open-ir');
        break;
      case 'close-ir':
        campaign.controls = { ...campaign.controls, ir: 0, doSet: 4.2, alkDose: 0 };
        runCampaignDay('close-ir');
        break;
      case 'rescue-sludge':
        if (beatIdx === 4) {
          applyPartialAndSync(
            {
              srt: 9,
              doSet: 2.4,
              ir: 2.5,
              alkDose: 80,
              intervention: expectedInterventionFor(4, campaign.dayInBeat),
            },
            'rescue-sludge'
          );
        } else {
          applyPartialAndSync(
            {
              srt: 10,
              doSet: 2.3,
              ir: 3.5,
              alkDose: 115,
              intervention: expectedInterventionFor(5, campaign.dayInBeat),
            },
            'rescue-sludge'
          );
        }
        break;
      case 'ignore-sludge':
        campaign.controls = {
          ...campaign.controls,
          intervention: 'none',
          doSet: 1.0,
          ir: 0,
        };
        runCampaignDay('ignore-sludge');
        break;
      case 'commit-day':
      case 'wait':
        runCampaignDay(id);
        break;
      default:
        break;
    }

    return buildState();
  }

  function takeSnapshot() {
    return JSON.stringify({
      campaign,
    });
  }

  function restoreSnapshot(snap) {
    const parsed = typeof snap === 'string' ? JSON.parse(snap) : snap;
    if (!parsed || !parsed.campaign) {
      return buildState();
    }
    campaign = clonePlain(parsed.campaign);
    if (silentDepth === 0) {
      deps.closeAllModals?.(false);
      syncAppFromCampaign();
    }
    return buildState();
  }

  function withoutNotifications(fn) {
    silentDepth += 1;
    try {
      return fn();
    } finally {
      silentDepth = Math.max(0, silentDepth - 1);
    }
  }

  // Initialize cleanly into Beat 0 without disrupting initial UI/coach state
  initBeatState(0);
  campaign.events = ['start:ca01-cmas'];

  return {
    version: 1,
    reset(seed = 1) {
      return resetCampaign(seed, { startCoach: false });
    },
    state: buildState,
    status() {
      return campaign.status;
    },
    phase() {
      return currentBeat().id;
    },
    progress: computeProgress,
    legalActions: getLegalActions,
    step: stepAction,
    snapshot: takeSnapshot,
    restore: restoreSnapshot,
    actionTags: getActionTags,
    withoutNotifications,
  };
}
