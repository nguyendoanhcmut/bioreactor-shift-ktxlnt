import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  KINETICS_20C,
  INTERVENTIONS,
  clamp,
  round,
  simulateDay,
  getMicroscopeProfile,
  previewLiveState,
} from './rules.js';

const levels = JSON.parse(
  fs.readFileSync(new URL('./data/shifts.json', import.meta.url), 'utf8')
);

test('Exports & HCMUT KINETICS_20C constants + INTERVENTIONS schema', () => {
  assert.equal(KINETICS_20C.Y, 0.40);
  assert.equal(KINETICS_20C.k, 12.5);
  assert.equal(KINETICS_20C.Ks, 10.0);
  assert.equal(KINETICS_20C.COD_per_VSS, 1.42);
  assert.equal(KINETICS_20C.O2_per_N_nitrif, 4.57);
  assert.equal(KINETICS_20C.Alk_per_N_nitrif, 7.14);
  assert.equal(KINETICS_20C.O2_credit_denit, 2.86);
  assert.equal(KINETICS_20C.Alk_rec_denit, 3.57);
  assert.equal(KINETICS_20C.Alk_min_target, 70.0);

  assert.equal(INTERVENTIONS.none.cost, 0);
  assert.equal(INTERVENTIONS.ras_chlorine.cost, 90);
  assert.equal(INTERVENTIONS.skim_foam.cost, 70);
  assert.equal(INTERVENTIONS.boost_ras.cost, 60);
  assert.equal(INTERVENTIONS.mbr_backwash.cost, 85);
  assert.equal(INTERVENTIONS.mbr_backwash.mbrOnly, true);

  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(round(3.14159, 2), 3.14);
});

test('Ch05.1 COD conservation (1.42 g COD/g VSS) & Monod kinetics', () => {
  const shift1 = levels.find((l) => l.id === 'shift-1');
  const inf = shift1.schedule[0]; // Q=10000, bCOD=260, temp=20
  const K = KINETICS_20C;

  // Test unclamped Monod formula at low SRT + cold temp where S_eff > 1.5
  const coldInf = { ...inf, temp: 10 };
  const srtLow = 2.0;
  const doLow = 1.0;
  const resMonod = simulateDay(
    shift1.initialState,
    { srt: srtLow, doSet: doLow, ir: 0, alkDose: 0, intervention: 'none' },
    coldInf,
    shift1.plant
  );
  const k_T = K.k * Math.pow(K.theta_k, coldInf.temp - 20);
  const b_T = K.b * Math.pow(K.theta_b, coldInf.temp - 20);
  const k_eff = k_T * (doLow / (0.2 + doLow));
  const expectedS = (K.Ks * (1 + b_T * srtLow)) / (srtLow * (K.Y * k_eff - b_T) - 1);
  assert.ok(expectedS > 1.5, 'Sanity check: unclamped Monod S_eff > 1.5');
  assert.ok(Math.abs(resMonod.S_eff - expectedS) < 0.2, `Expected Monod S_eff ~ ${expectedS}, got ${resMonod.S_eff}`);

  // Verify carbonaceous O2 demand with 1.42 g COD/g VSS at normal operating SRT=6
  const srt = 6;
  const doSet = 2.0;
  const res = simulateDay(
    shift1.initialState,
    { srt, doSet, ir: 0, alkDose: 0, intervention: 'none' },
    inf,
    shift1.plant
  );
  const dS = inf.bCOD - res.S_eff;
  const P_X_bio = (inf.Q * K.Y * dS) / (1 + K.b * srt);
  const expectedRoC = (inf.Q * dS - 1.42 * P_X_bio) / 1000;
  assert.ok(Math.abs(res.Ro_C_kg - expectedRoC) <= 3, `Expected Ro_C_kg ~ ${expectedRoC}, got ${res.Ro_C_kg}`);
  assert.ok(res.FM_b > 0, 'FM_b should be positive');
});

test('Ch05.2 & Ch07 stoichiometry: 4.57 O2, 7.14 Alk consumed, 3.57 Alk recovered, 2.86 O2 credit, DO carryover penalty', () => {
  const shift4 = levels.find((l) => l.id === 'shift-4');
  const inf = shift4.schedule[0];
  const resNoIR = simulateDay(
    shift4.initialState,
    { srt: 10, doSet: 2.2, ir: 0, alkDose: 120, intervention: 'none' },
    inf,
    shift4.plant
  );
  const resWithIR = simulateDay(
    shift4.initialState,
    { srt: 10, doSet: 2.2, ir: 3.0, alkDose: 120, intervention: 'none' },
    inf,
    shift4.plant
  );
  const resHighDO = simulateDay(
    shift4.initialState,
    { srt: 10, doSet: 4.2, ir: 3.0, alkDose: 120, intervention: 'none' },
    inf,
    shift4.plant
  );

  // Verify 4.57 O2/N and 7.14 Alk/N on nitrification
  const expectedRoN = (4.57 * inf.Q * resWithIR.NOx) / 1000;
  assert.ok(Math.abs(resWithIR.Ro_N_kg - expectedRoN) <= 5, `Expected Ro_N_kg ~ ${expectedRoN}, got ${resWithIR.Ro_N_kg}`);
  assert.ok(Math.abs(resWithIR.alkConsumed - 7.14 * resWithIR.NOx) <= 1.0, 'alkConsumed should match 7.14 * NOx');

  // Higher IR must cut NO3_eff, recover alkalinity (~3.57 * dN), and credit O2 (~2.86 * Q * dN / 1000)
  assert.ok(resWithIR.NO3_eff < resNoIR.NO3_eff, 'IR must lower NO3_eff');
  assert.ok(Math.abs(resWithIR.alkRecovered - 3.57 * resWithIR.dN_denit) <= 1.0, 'alkRecovered should match 3.57 * dN');
  assert.ok(Math.abs(resWithIR.O2_credit_kg - (2.86 * inf.Q * resWithIR.dN_denit) / 1000) <= 5, 'O2_credit_kg should match 2.86 * Q * dN / 1000');
  assert.ok(resWithIR.alkRem > resNoIR.alkRem + 30, 'Denitrification must recover alkalinity');
  assert.ok(resWithIR.O2_credit_kg > 300, 'Denitrification must generate O2 credit');
  assert.ok(resWithIR.Ro_net_kg < resNoIR.Ro_net_kg, 'Net O2 demand must drop with preanoxic denit');

  // DO carryover penalty when DO > 2.2 with IR > 0 lowers sdnr_adj
  assert.ok(resHighDO.sdnr_adj < resWithIR.sdnr_adj, `High DO carryover should reduce sdnr_adj (${resHighDO.sdnr_adj} < ${resWithIR.sdnr_adj})`);
});

test('Ch05.2 Arrhenius winter shock: low SRT washes out AOB at 12C while high SRT preserves nitrification', () => {
  const shift3 = levels.find((l) => l.id === 'shift-3');
  const coldDay = shift3.schedule[2]; // 12C
  const washout = simulateDay(
    shift3.initialState,
    { srt: 3.2, doSet: 2.0, ir: 0, alkDose: 100, intervention: 'none' },
    coldDay,
    shift3.plant
  );
  const stable = simulateDay(
    shift3.initialState,
    { srt: 12, doSet: 2.5, ir: 0, alkDose: 120, intervention: 'none' },
    coldDay,
    shift3.plant
  );

  assert.equal(washout.aobWashout, true, 'Expected aobWashout=true at 12C SRT=3.2');
  assert.ok(washout.NH4_eff > 15, `Expected AOB washout at 12C SRT=3.2, got ${washout.NH4_eff}`);
  assert.equal(stable.aobWashout, false, 'Expected aobWashout=false at 12C SRT=12');
  assert.ok(stable.NH4_eff <= 4.0, `Expected good nitrification at 12C SRT=12, got ${stable.NH4_eff}`);
});

test('Ch06 troubleshooting: Bulking (SVI), Nocardioform Foaming, and Rising Sludge (N2)', () => {
  // 1. Bulking
  const shift5 = levels.find((l) => l.id === 'shift-5');
  const badBulk = simulateDay(
    shift5.initialState,
    { srt: 16, doSet: 0.8, ir: 1.0, alkDose: 60, intervention: 'none' },
    shift5.schedule[0],
    shift5.plant
  );
  const rescueBulk = simulateDay(
    shift5.initialState,
    { srt: 9, doSet: 2.4, ir: 2.5, alkDose: 80, intervention: 'ras_chlorine' },
    shift5.schedule[0],
    shift5.plant
  );
  assert.ok(badBulk.svi > 190, 'Low DO should worsen SVI');
  assert.ok(rescueBulk.svi < 150, `RAS chlorine + DO>=2.4 should rescue SVI < 150, got ${rescueBulk.svi}`);

  // 2. Foaming (long SRT + grease vs skim_foam + shorter SRT)
  const badFoam = simulateDay(
    { ...shift5.initialState, svi: 110, foam: 50 },
    { srt: 17, doSet: 2.8, ir: 2.0, alkDose: 80, intervention: 'none' },
    shift5.schedule[0], // grease = 20
    shift5.plant
  );
  const rescueFoam = simulateDay(
    { ...shift5.initialState, svi: 110, foam: 68 },
    { srt: 9, doSet: 2.2, ir: 2.0, alkDose: 80, intervention: 'skim_foam' },
    shift5.schedule[0],
    shift5.plant
  );
  assert.ok(badFoam.foam > 70, `Long SRT + high grease should worsen foam, got ${badFoam.foam}`);
  assert.ok(rescueFoam.foam < 25, `skim_foam + SRT<=11 should clear foam, got ${rescueFoam.foam}`);

  // 3. Rising sludge (warm water + high NO3 + slow RAS vs boost_ras + high IR)
  const shift6 = levels.find((l) => l.id === 'shift-6');
  const badRising = simulateDay(
    { ...shift6.initialState, rising: 30 },
    { srt: 10, doSet: 2.2, ir: 0, alkDose: 120, intervention: 'none' },
    shift6.schedule[0], // 25C
    shift6.plant
  );
  const rescueRising = simulateDay(
    { ...shift6.initialState, rising: 55 },
    { srt: 10, doSet: 2.3, ir: 3.5, alkDose: 90, intervention: 'boost_ras' },
    shift6.schedule[0],
    shift6.plant
  );
  assert.ok(badRising.rising > 55, `Warm water + high NO3 should increase rising sludge, got ${badRising.rising}`);
  assert.ok(rescueRising.rising === 0, `High IR + boost_ras should eliminate rising sludge, got ${rescueRising.rising}`);
});

test('Ch06 & Ch07 MBR mode: ultra-low TSS, X_m biomass balance, TMP fouling & mbr_backwash', () => {
  const shift7 = levels.find((l) => l.id === 'shift-7');
  assert.ok(shift7, 'shift-7 (MBR) must exist in levels.json');
  assert.equal(shift7.plant.mode, 'mbr');

  const noBackwash = simulateDay(
    shift7.initialState, // tmp = 28
    { srt: 10, doSet: 1.2, ir: 1.2, alkDose: 90, intervention: 'none' },
    shift7.schedule[0],
    shift7.plant
  );
  const withBackwash = simulateDay(
    shift7.initialState, // tmp = 28
    { srt: 10, doSet: 2.6, ir: 1.2, alkDose: 90, intervention: 'mbr_backwash' },
    shift7.schedule[0],
    shift7.plant
  );

  // Membrane tank biomass balance: X_m = X_aer * (1 + R_ras) / R_ras
  const expectedXm = round((withBackwash.X_aer * (1 + shift7.plant.R_ras)) / shift7.plant.R_ras, 0);
  assert.ok(Math.abs(withBackwash.X_m - expectedXm) <= 2, `Expected X_m ~ ${expectedXm}, got ${withBackwash.X_m}`);

  // Low DO without backwash drives TMP > 35 and fails checks.tmp
  assert.ok(noBackwash.tmp > shift7.initialState.tmp + 4, `Expected TMP to rise sharply at low DO, got ${noBackwash.tmp}`);
  assert.equal(noBackwash.checks.tmp, false, 'TMP > 35 must fail checks.tmp');

  // mbr_backwash lowers TMP significantly and keeps TSS_eff ultra-low (~1.2 mg/L <= 5)
  assert.ok(withBackwash.tmp < 20, `mbr_backwash should drop TMP below 20 kPa, got ${withBackwash.tmp}`);
  assert.equal(withBackwash.checks.tmp, true);
  assert.ok(withBackwash.TSS_eff <= 2.0, `MBR TSS_eff should be ultra-low (<=2.0), got ${withBackwash.TSS_eff}`);
  assert.equal(withBackwash.microDiagnosis.condition, 'healthy');
});

test('getMicroscopeProfile classifies all 6 biological conditions with normalized 0..1 indices', () => {
  const cases = [
    { input: { svi: 105, foam: 10, rising: 0, pH: 7.1, aobWashout: false }, expected: 'healthy', sev: 'ok' },
    { input: { svi: 195, foam: 15, rising: 0, pH: 7.0, aobWashout: false }, expected: 'bulking', sev: 'danger' },
    { input: { svi: 110, foam: 75, rising: 0, pH: 7.0, aobWashout: false }, expected: 'foaming', sev: 'danger' },
    { input: { svi: 110, foam: 15, rising: 65, pH: 7.0, aobWashout: false }, expected: 'rising', sev: 'danger' },
    { input: { svi: 110, foam: 10, rising: 0, pH: 6.3, aobWashout: true }, expected: 'washout', sev: 'danger' },
    { input: { svi: 115, foam: 15, rising: 0, pH: 7.0, aobWashout: false, tmp: 42 }, expected: 'fouling', sev: 'danger' },
  ];

  for (const c of cases) {
    const p = getMicroscopeProfile(c.input);
    assert.equal(p.condition, c.expected, `Expected condition ${c.expected}, got ${p.condition}`);
    assert.equal(p.severity, c.sev, `Expected severity ${c.sev}, got ${p.severity}`);
    assert.ok(p.title.length > 5 && p.summary.length > 10 && p.remedy.length > 10);
    for (const metric of ['flocDensity', 'filamentIndex', 'nocardiaIndex', 'n2Bubbles', 'ciliateActivity', 'clarity']) {
      assert.ok(p[metric] >= 0 && p[metric] <= 1, `${metric} out of 0..1 range: ${p[metric]}`);
    }
  }
});

test('previewLiveState smoothly interpolates between prevState and target across progress 0..1', () => {
  const shift7 = levels.find((l) => l.id === 'shift-7');
  const controls = { srt: 10, doSet: 2.6, ir: 1.2, alkDose: 90, intervention: 'mbr_backwash' };

  const p0 = previewLiveState(shift7.initialState, controls, shift7.schedule[0], shift7.plant, 0);
  const pMid = previewLiveState(shift7.initialState, controls, shift7.schedule[0], shift7.plant, 0.5);
  const p1 = previewLiveState(shift7.initialState, controls, shift7.schedule[0], shift7.plant, 1);

  assert.equal(p1.S_eff, p1.target.S_eff);
  assert.equal(p1.tmp, p1.target.tmp);
  assert.equal(p1.X_m, p1.target.X_m);
  assert.equal(p1.dailyCost, p1.target.dailyCost);
  assert.deepEqual(p1.checks, p1.target.checks);
  assert.equal(p1.allCompliant, p1.target.allCompliant);
  assert.ok(pMid.tmp < p0.tmp && pMid.tmp > p1.tmp, `Expected TMP at 0.5 (${pMid.tmp}) between p0 (${p0.tmp}) and p1 (${p1.tmp})`);
  assert.ok(pMid.microDiagnosis && typeof pMid.microDiagnosis.condition === 'string');
});

test('All 7 shifts have radio dispatches on every day, are winnable with informed controls, and fail with naive defaults', () => {
  assert.equal(levels.length, 7, 'Expected 7 shifts in levels.json');

  const solutions = {
    'shift-1': () => ({ srt: 6, doSet: 2.0, ir: 0, alkDose: 0, intervention: 'none' }),
    'shift-2': () => ({ srt: 9, doSet: 2.2, ir: 0, alkDose: 165, intervention: 'none' }),
    'shift-3': () => ({ srt: 12, doSet: 2.5, ir: 0, alkDose: 130, intervention: 'none' }),
    'shift-4': () => ({ srt: 10, doSet: 2.2, ir: 3.0, alkDose: 75, intervention: 'none' }),
    'shift-5': (day) => ({
      srt: 9,
      doSet: 2.4,
      ir: 2.5,
      alkDose: 80,
      intervention: day === 1 ? 'ras_chlorine' : day === 2 ? 'skim_foam' : 'none',
    }),
    'shift-6': (day) => ({
      srt: 10,
      doSet: 2.3,
      ir: 3.5,
      alkDose: 90,
      intervention: day === 1 ? 'boost_ras' : 'none',
    }),
    'shift-7': (day) => ({
      srt: 10,
      doSet: 2.6,
      ir: 1.2,
      alkDose: 95,
      intervention: day === 2 ? 'mbr_backwash' : 'none',
    }),
  };

  for (const shift of levels) {
    // Verify radio object on every schedule day
    for (const row of shift.schedule) {
      assert.ok(row.radio, `${shift.id} day ${row.day} missing radio field`);
      assert.ok(row.radio.speaker && row.radio.role && row.radio.text, `${shift.id} day ${row.day} incomplete radio`);
      assert.ok(['info', 'warn', 'alert'].includes(row.radio.severity), `${shift.id} day ${row.day} invalid radio severity`);
    }

    // Run informed solution
    let st = { ...shift.initialState, day: 0, totalCost: 0, compliantDays: 0 };
    for (const row of shift.schedule) {
      st = simulateDay(st, solutions[shift.id](row.day), row, shift.plant);
    }
    assert.ok(
      st.compliantDays >= shift.minCompliantDays,
      `${shift.id} informed failed compliance: ${st.compliantDays}/${shift.minCompliantDays}, last=${JSON.stringify(st.checks)}`
    );
    assert.ok(
      st.totalCost <= shift.budget,
      `${shift.id} informed exceeded budget: ${st.totalCost} > ${shift.budget}`
    );

    // Run naive default controls — must fail!
    let naive = { ...shift.initialState, day: 0, totalCost: 0, compliantDays: 0 };
    for (const row of shift.schedule) {
      naive = simulateDay(naive, shift.defaultControls, row, shift.plant);
    }
    assert.ok(
      naive.compliantDays < shift.minCompliantDays || naive.totalCost > shift.budget,
      `${shift.id} should NOT be winnable by doing nothing with default controls!`
    );
  }
});
