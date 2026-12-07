/**
 * Bioreactor Shift — Pure Simulation Engine (HCMUT KTXLNT Ch05.1, Ch05.2, Ch06, Ch07)
 * Deterministic turn-based (1 turn = 1 operational day) activated sludge, preanoxic & MBR model.
 */

export const KINETICS_20C = Object.freeze({
  // Heterotrophs (Ch05.1 / Ch06)
  Y: 0.40,          // g VSS / g bCOD
  k: 12.5,          // g bCOD / (g VSS * d)  -> mu_m = Y*k = 5.0 d^-1
  Ks: 10.0,         // g bCOD / m^3
  b: 0.12,          // d^-1
  fd: 0.15,         // cell debris fraction
  theta_k: 1.07,
  theta_b: 1.04,

  // Nitrifiers AOB (Ch05.2 / Ch06)
  mu_max_AOB: 0.90, // d^-1
  theta_AOB: 1.072,
  b_AOB: 0.17,      // d^-1
  theta_bAOB: 1.029,
  Ko_AOB: 0.50,     // mg/L DO
  K_NH4: 0.50,      // g NH4-N / m^3

  // Denitrification (Ch07)
  theta_SDNR: 1.026,
  O2_per_N_nitrif: 4.57,     // g O2 / g N
  Alk_per_N_nitrif: 7.14,    // g CaCO3 / g N
  O2_credit_denit: 2.86,     // g O2 / g N
  Alk_rec_denit: 3.57,       // g CaCO3 / g N
  COD_per_VSS: 1.42,         // g COD / g VSS
  N_in_biomass: 0.12,        // g N / g VSS (14/113)
  Alk_min_target: 70.0,      // g CaCO3 / m^3 for pH 6.8-7.0
});

export const INTERVENTIONS = Object.freeze({
  none: { id: 'none', label: 'Không can thiệp', cost: 0 },
  ras_chlorine: { id: 'ras_chlorine', label: 'Châm Clo liều thấp vào RAS (trị bung sợi)', cost: 90 },
  skim_foam: { id: 'skim_foam', label: 'Vớt váng mặt & phá bọt (trị Nocardioform)', cost: 70 },
  boost_ras: { id: 'boost_ras', label: 'Tăng bơm RAS rút nhanh bùn đáy bể lắng', cost: 60 },
  mbr_backwash: { id: 'mbr_backwash', label: 'Rửa ngược & hóa chất màng MBR (hạ TMP)', cost: 85, mbrOnly: true },
});

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function round(v, digits = 1) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/**
 * Pure microscopic floc & biological health diagnosis (100x wet-mount view, HCMUT Ch06 & Ch07).
 * @param {object} st - State or simulation result containing svi, foam, rising, pH, aobWashout, tmp
 */
export function getMicroscopeProfile(st = {}) {
  const svi = Number(st.svi ?? 105);
  const foam = Number(st.foam ?? 10);
  const rising = Number(st.rising ?? 0);
  const pH = Number(st.pH ?? 7.1);
  const aobWashout = Boolean(st.aobWashout);
  const tmp = st.tmp != null ? Number(st.tmp) : null;

  const filamentIndex = round(clamp((svi - 130) / 100, 0, 1), 2);
  const nocardiaIndex = round(clamp((foam - 25) / 65, 0, 1), 2);
  const n2Bubbles = round(clamp((rising - 25) / 65, 0, 1), 2);
  const pHPenalty = pH < 6.8 ? clamp((6.8 - pH) * 0.9, 0, 0.7) : 0;
  const washoutPenalty = aobWashout ? 0.35 : 0;
  const foulingIndex = tmp != null ? clamp((tmp - 26) / 20, 0, 1) : 0;

  const ciliateActivity = round(
    clamp(0.92 - pHPenalty - washoutPenalty - filamentIndex * 0.28 - nocardiaIndex * 0.2, 0.08, 1),
    2
  );
  const flocDensity = round(
    clamp(0.88 - filamentIndex * 0.48 - n2Bubbles * 0.30 - pHPenalty * 0.35 - washoutPenalty * 0.25, 0.15, 0.98),
    2
  );
  const clarity = round(
    clamp(0.92 - filamentIndex * 0.35 - nocardiaIndex * 0.30 - n2Bubbles * 0.35 - foulingIndex * 0.18 - washoutPenalty * 0.15, 0.12, 0.98),
    2
  );

  // Determine dominant abnormal condition by normalized urgency score
  const scores = {
    bulking: svi > 150 ? 1.0 + (svi - 150) / 50 : (svi > 135 ? 0.5 + (svi - 135) / 30 : 0),
    foaming: foam > 55 ? 1.0 + (foam - 55) / 35 : (foam > 35 ? 0.5 + (foam - 35) / 40 : 0),
    rising: rising > 45 ? 1.0 + (rising - 45) / 40 : (rising > 28 ? 0.5 + (rising - 28) / 34 : 0),
    fouling: tmp != null ? (tmp > 35 ? 1.15 + (tmp - 35) / 15 : (tmp > 30 ? 0.55 + (tmp - 30) / 10 : 0)) : 0,
    washout: (aobWashout ? 1.05 : 0) + (pH < 6.6 ? 0.9 + (6.6 - pH) * 1.5 : (pH < 6.8 ? 0.45 : 0)),
  };

  let condition = 'healthy';
  let maxScore = 0;
  for (const [key, sc] of Object.entries(scores)) {
    if (sc > maxScore) {
      maxScore = sc;
      condition = key;
    }
  }

  const severity = maxScore >= 1.0 ? 'danger' : maxScore > 0 ? 'warn' : 'ok';

  const profiles = {
    healthy: {
      title: 'Bông bùn đặc khỏe (Vorticella hoạt động mạnh)',
      summary: 'Bông bùn kết tụ tròn chắc, nước kẽ bông trong, trùng loa kèn Vorticella bám rìa bông hoạt động đều.',
      remedy: 'Duy trì chế độ SRT, DO và cân bằng kiềm hiện tại; theo dõi tải đầu vào.',
    },
    bulking: {
      title: 'Bung bùn vi khuẩn sợi (Filamentous Bulking)',
      summary: 'Mạng sợi dài đan cầu giữa các bông bùn làm bông xốp, khó nén, SVI tăng cao gây cuốn trôi TSS.',
      remedy: 'Nâng DO ≥ 2.0 mg/L, giữ pH ≥ 6.8 và cân nhắc bấm nút "Clo RAS" (châm Clo liều thấp vào dòng RAS) để cắt sợi.',
    },
    foaming: {
      title: 'Nổi bọt sinh học Nocardioform',
      summary: 'Vi khuẩn sợi phân nhánh kỵ nước (Nocardia/Microthrix) kết tụ với bọt khí và dầu mỡ thành mảng váng nâu dày.',
      remedy: 'Giảm SRT xuống ≤ 11 ngày, kiểm soát dầu mỡ đầu vào và bấm nút "Vớt bọt" để phá lớp váng mặt.',
    },
    rising: {
      title: 'Trồi bùn do bọt khí N₂ (Rising Sludge)',
      summary: 'Bọt khí N₂ li ti bám chặt vào bông bùn do khử nitrat ngoài ý muốn ở đáy bể lắng, kéo cả mảng bùn nổi lên mặt.',
      remedy: 'Tăng tuần hoàn nội IR để khử NO₃⁻ tại ngăn thiếu khí và bấm nút "Tăng RAS" để rút nhanh bùn đáy bể lắng.',
    },
    washout: {
      title: 'Sốc pH / Rửa trôi vi sinh vật Nitrat hóa (AOB)',
      summary: 'Bông bùn rời rạc nhỏ vụn (pinpoint floc), hoạt tính trùng lông tụt mạnh; quần thể AOB bị rửa trôi hoặc ức chế axit.',
      remedy: 'Tăng SRT vượt SRT_min của AOB, giữ DO ≥ 2.2 mg/L và bổ sung kiềm để kéo pH về 6.8–7.2.',
    },
    fouling: {
      title: 'Tắc nghẽn bánh bùn bề mặt màng MBR (Fouling)',
      summary: 'Lớp EPS và bông bùn nén đặc bám kín lỗ rỗng sợi màng làm áp suất xuyên màng TMP tăng vọt.',
      remedy: 'Bấm nút "Rửa MBR" (rửa ngược & hóa chất màng), giữ sục khí thổi sạch màng DO ≥ 2.5 mg/L và khống chế MLSS.',
    },
  };

  return {
    condition,
    severity,
    ...profiles[condition],
    flocDensity,
    filamentIndex,
    nocardiaIndex,
    n2Bubbles,
    ciliateActivity,
    clarity,
  };
}

/**
 * Compute steady-state + daily dynamic state for one operational day.
 * @param {object} state - Current plant state
 * @param {object} controls - { srt, doSet, ir, alkDose, intervention }
 * @param {object} influent - { Q, bCOD, TKN, alkIn, temp, grease, nbVSS }
 * @param {object} plant - { mode?, V_aer, V_anox, R_ras, hasAnoxic, targets }
 */
export function simulateDay(state, controls, influent, plant) {
  const K = KINETICS_20C;
  const isMBR = plant.mode === 'mbr';
  const srt = clamp(Number(controls.srt), 2, 20);
  const doSet = clamp(Number(controls.doSet), 0.4, 5.0);
  const ir = plant.hasAnoxic ? clamp(Number(controls.ir), 0, 5.0) : 0;
  const alkDose = clamp(Number(controls.alkDose), 0, 200);
  const rawIntervention = INTERVENTIONS[controls.intervention] ? controls.intervention : 'none';
  const intervention = (INTERVENTIONS[rawIntervention].mbrOnly && !isMBR) ? 'none' : rawIntervention;

  const { Q, bCOD: S0, TKN: TKN0, alkIn, temp, grease = 0, nbVSS = 25 } = influent;
  const R_ras = (plant.R_ras ?? 0.5) + (intervention === 'boost_ras' ? 0.35 : 0);

  // 1. Arrhenius temperature adjustments
  const k_T = K.k * Math.pow(K.theta_k, temp - 20);
  const b_T = K.b * Math.pow(K.theta_b, temp - 20);
  const mu_AOB_T = K.mu_max_AOB * Math.pow(K.theta_AOB, temp - 20);
  const b_AOB_T = K.b_AOB * Math.pow(K.theta_bAOB, temp - 20);

  // 2. Heterotrophic COD removal (Ch05.1 Monod)
  // Low DO (< 0.8) slightly limits heterotrophs (Ko,H = 0.2 mg/L)
  const doFactorH = doSet / (0.2 + doSet);
  const k_eff = k_T * doFactorH;
  const denomH = srt * (K.Y * k_eff - b_T) - 1;
  let S_eff;
  if (denomH <= 0.05) {
    S_eff = S0 * 0.85; // heterotroph washout
  } else {
    S_eff = clamp((K.Ks * (1 + b_T * srt)) / denomH, 1.5, S0);
  }
  const dS = Math.max(0, S0 - S_eff);

  // Biomass production (g VSS / d)
  const P_X_bio = (Q * K.Y * dS) / (1 + b_T * srt);
  const P_X_debris = K.fd * b_T * P_X_bio * srt;
  const P_X_vss = P_X_bio + P_X_debris + Q * nbVSS;

  // MLVSS in aerobic tank (g/m^3 = mg/L)
  const maxXaer = isMBR ? 12000 : 9000;
  const X_aer = clamp((P_X_vss * srt) / plant.V_aer, 500, maxXaer);
  const X_bio = clamp((P_X_bio * srt) / plant.V_aer, 300, isMBR ? 9000 : 6500);

  // Membrane tank biomass balance for MBR: R * X_m = (1 + R) * X_aer
  const X_m = isMBR ? round((X_aer * (1 + R_ras)) / Math.max(0.5, R_ras), 0) : null;

  // 3. Previous day pH effect on AOB (alkalinity feedback loop!)
  const prevPH = state.pH ?? 7.1;
  const pHFactorAOB = prevPH >= 6.8 ? 1.0 : clamp(1.0 - (6.8 - prevPH) * 0.72, 0.18, 1.0);
  const chlShock = intervention === 'ras_chlorine' ? 0.92 : 1.0;

  // 4. Nitrification AOB dual-Monod (Ch05.2)
  const mu_AOB_eff = mu_AOB_T * (doSet / (K.Ko_AOB + doSet)) * pHFactorAOB * chlShock;
  const netMuAOB = mu_AOB_eff - b_AOB_T;
  const srtMinAOB = netMuAOB > 0.01 ? 1 / netMuAOB : 99;

  const N_assim = (K.N_in_biomass * P_X_bio) / Q; // g N / m^3 assimilated into biomass
  const TKN_avail = Math.max(0, TKN0 - N_assim);

  let NH4_eff;
  let aobWashout = false;
  if (netMuAOB <= 0.01 || srt <= srtMinAOB * 1.02) {
    aobWashout = true;
    NH4_eff = TKN_avail * 0.92;
  } else {
    const denomN = srt * netMuAOB - 1;
    NH4_eff = clamp((K.K_NH4 * (1 + b_AOB_T * srt)) / denomN, 0.3, TKN_avail);
  }

  const NOx = Math.max(0, TKN_avail - NH4_eff); // g N / m^3 nitrified

  // 5. Preanoxic Denitrification (Ch07)
  let dN_denit = 0;
  let NO3_eff = NOx;
  let sdnr_adj = 0;
  let FM_b = clamp((Q * S0) / Math.max(1, plant.V_aer * X_bio), 0.05, 5.0);
  if (plant.hasAnoxic && plant.V_anox > 0 && NOx > 0.1) {
    const R_total = R_ras + ir;
    const NO3_hydraulic_floor = NOx / (1 + R_total);
    const maxRemovableByRecycle = Math.max(0, NOx - NO3_hydraulic_floor);

    // F/M_b in anoxic zone (g bCOD / (g active biomass * d))
    FM_b = clamp((Q * S0) / Math.max(1, plant.V_anox * X_bio), 0.15, 4.5);
    const sdnr_20 = 0.213 + 0.118 * Math.log(Math.max(0.2, FM_b));
    const sdnr_T = Math.max(0.03, sdnr_20 * Math.pow(K.theta_SDNR, temp - 20));
    // High DO carried over by high IR eats rbCOD in anoxic zone (Ch07)
    const doCarryoverPenalty = Math.max(0, (doSet - 2.2) * ir * 0.012);
    sdnr_adj = Math.max(0.02, sdnr_T - 0.012 - doCarryoverPenalty);

    const NO_r_capacity_mgL = (plant.V_anox * X_bio * sdnr_adj) / Q;
    dN_denit = Math.min(maxRemovableByRecycle, NO_r_capacity_mgL);
    NO3_eff = Math.max(0.2, NOx - dN_denit);
  }

  // 6. Alkalinity & pH balance (Ch05.2 & Ch07)
  const alkConsumed = K.Alk_per_N_nitrif * NOx;
  const alkRecovered = K.Alk_rec_denit * dN_denit;
  const alkRem = alkIn + alkDose - alkConsumed + alkRecovered;

  // pH response when residual alkalinity drops below 70 g CaCO3/m3
  let pH;
  if (alkRem >= K.Alk_min_target) {
    pH = clamp(7.0 + (alkRem - 70) * 0.0025, 7.0, 7.6);
  } else {
    pH = clamp(7.0 - (70 - alkRem) * 0.016, 5.6, 6.99);
  }

  // 7. Oxygen Demand & Power (Ch05.1, Ch05.2, Ch06, Ch07)
  const Ro_C_kg = Math.max(0, (Q * dS - K.COD_per_VSS * P_X_bio) / 1000);
  const Ro_N_kg = (K.O2_per_N_nitrif * Q * NOx) / 1000;
  const O2_credit_kg = (K.O2_credit_denit * Q * dN_denit) / 1000;
  const Ro_net_kg = Math.max(10, Ro_C_kg + Ro_N_kg - O2_credit_kg);

  // SOTR penalty for pushing DO closer to saturation (Cs ~ 9.0 mg/L at 20C)
  const Cs = 9.08 * Math.pow(1.024, 20 - temp);
  const drivingForce = Math.max(0.18, (Cs - doSet) / Cs);
  const sotr_kg = Ro_net_kg / (0.65 * drivingForce);

  // 8. Activated Sludge Troubleshooting Dynamics (Ch06 Slide 67-74)
  // 8a. Bulking (SVI mL/g): low DO (<1.5) or low pH (<6.6) grows filaments
  let svi = state.svi ?? 105;
  if (doSet < 1.5) svi += (1.5 - doSet) * 32;
  else if (doSet >= 2.0) svi -= 14;
  if (pH < 6.6) svi += (6.6 - pH) * 28;
  if (intervention === 'ras_chlorine') svi -= 38;
  svi = clamp(svi, 80, 260);

  // 8b. Foaming (0-100%): long SRT (>13.5 d) + grease / intense fine-bubble aeration
  let foam = state.foam ?? 10;
  if (srt > 13.5) foam += (srt - 13.5) * 5.5 + grease * 0.4;
  else if (srt <= 11) foam -= 10;
  if (grease > 15 && doSet > 2.5) foam += 12;
  if (intervention === 'skim_foam') foam -= 42;
  foam = clamp(foam, 0, 100);

  // 8c. Rising Sludge in Clarifier (0-100%): high NO3_eff (> 14 mg/L) in warm water (>= 20C) & slow RAS
  // MBR has no gravity secondary clarifier, so rising sludge decays to 0
  let rising = state.rising ?? 0;
  if (isMBR) {
    rising = clamp(rising - 30, 0, 100);
  } else {
    if (NO3_eff > 14 && temp >= 20 && R_ras < 0.75) {
      rising += (NO3_eff - 14) * 3.8 + (temp - 19) * 2.2;
    } else {
      rising -= 24;
    }
    if (intervention === 'boost_ras') rising -= 38;
    rising = clamp(rising, 0, 100);
  }

  // 8d. MBR Membrane Fouling Dynamics (TMP in kPa, Ch06 & Ch07)
  let tmp = null;
  if (isMBR) {
    tmp = state.tmp ?? 14;
    const fluxFactor = Q / 10000;
    const mlssFouling = X_m > 12000
      ? 2.4 + (X_m - 12000) * 0.0012
      : Math.max(0, (X_m - 4500) * 0.0003);
    const scourPenalty = doSet < 2.2
      ? (2.2 - doSet) * 4.2
      : (doSet >= 2.5 ? -0.5 : 0);
    const foamFouling = foam > 25 ? (foam - 25) * 0.07 : 0;
    const tmpGain = clamp(3.6 * fluxFactor + mlssFouling + scourPenalty + foamFouling, 2.8, 11.5);
    tmp += tmpGain;
    if (intervention === 'mbr_backwash') {
      tmp -= 16;
    }
    tmp = clamp(tmp, 8, 55);
  }

  // 9. Effluent TSS (mg/L) — Membrane retention for MBR vs Gravity Clarifier
  let TSS_eff;
  if (isMBR) {
    TSS_eff = round(clamp(1.2 + (tmp > 35 ? (tmp - 35) * 0.4 : 0), 0.5, 18), 1);
  } else {
    TSS_eff = 10 + (X_aer / 4000) * 6;
    if (svi > 150) TSS_eff += (svi - 150) * 0.52;      // bulking washout
    if (foam > 55) TSS_eff += (foam - 55) * 0.30;      // scum carryover
    if (rising > 45) TSS_eff += (rising - 45) * 0.48;  // rising sludge blanket
    TSS_eff = clamp(TSS_eff, 5, 120);
  }

  const TN_eff = NH4_eff + NO3_eff + 1.5; // + organic N residual

  // 10. Daily Operating Cost (USD/day proxy for trade-off clarity)
  const aerationCost = sotr_kg * 0.14;
  const pumpCost = (ir * Q * 0.0045) + (R_ras * Q * 0.003);
  const alkCost = (alkDose * Q / 1000) * 0.42;
  const actionCost = INTERVENTIONS[intervention].cost;
  const dailyCost = aerationCost + pumpCost + alkCost + actionCost;

  // 11. Compliance check against shift targets
  const t = plant.targets;
  const checks = {
    bCOD: S_eff <= t.bCOD,
    TSS: TSS_eff <= t.TSS,
    NH4: t.NH4 == null ? true : NH4_eff <= t.NH4,
    NO3: t.NO3 == null ? true : NO3_eff <= t.NO3,
    alk: t.alk == null ? true : alkRem >= t.alk,
  };
  if (t.tmp != null) {
    checks.tmp = tmp <= t.tmp;
  }
  const allCompliant = Object.values(checks).every(Boolean);

  // 12. Generate concise Vietnamese diagnostic explanations grounded in formulas
  const notes = [];
  if (aobWashout && t.NH4 != null) {
    notes.push(`Rửa trôi AOB! Ở ${temp}°C & DO=${round(doSet, 1)}, SRT_min ≈ ${round(srtMinAOB, 1)} ngày > SRT=${round(srt, 1)} ngày → cần tăng SRT hoặc DO.`);
  }
  if (alkRem < K.Alk_min_target) {
    notes.push(`Thiếu kiềm (${round(alkRem, 0)} < 70 g/m³)! Nitrat hóa ngốn 7.14×${round(NOx, 1)}=${round(alkConsumed, 0)} g/m³ làm pH tụt còn ${round(pH, 2)}, ức chế AOB.`);
  } else if (plant.hasAnoxic && dN_denit > 3) {
    notes.push(`Khử nitrat tốt (${round(dN_denit, 1)} mg N/L): thu hồi ${round(alkRecovered, 0)} g CaCO₃/m³ kiềm (3.57×ΔN) và tiết kiệm ${round(O2_credit_kg, 0)} kg O₂/ngày (2.86×ΔN).`);
  }
  if (isMBR) {
    if (tmp > (t.tmp ?? 35)) {
      notes.push(`Cảnh báo TẮC MÀNG MBR (TMP=${round(tmp, 1)} > ${t.tmp ?? 35} kPa)! Bấm nút "Rửa MBR" để rửa ngược & hóa chất màng, đồng thời giữ sục khí thổi màng DO ≥ 2.5 mg/L.`);
    } else if (intervention === 'mbr_backwash') {
      notes.push(`Rửa ngược & hóa chất màng MBR thành công: TMP hạ còn ${round(tmp, 1)} kPa, giữ TSS siêu thấp (${round(TSS_eff, 1)} mg/L).`);
    }
    if (X_m > 12000) {
      notes.push(`Sinh khối bể màng cao (X_m = X_aer·(1+R)/R = ${round(X_m, 0)} mg/L > 12,000) làm tăng nhanh tốc độ tắc màng TMP.`);
    }
  }
  if (svi > 150) {
    notes.push(`Cảnh báo BUNG BÙN (SVI=${round(svi, 0)} > 150 mL/g)! DO thấp (<1.5) hoặc pH thấp kích thích vi khuẩn sợi → nâng DO ≥ 2.0 và cân nhắc châm Clo liều thấp vào RAS.`);
  }
  if (foam > 55) {
    notes.push(`Cảnh báo NỔI BỌT Nocardioform (${round(foam, 0)}%)! SRT quá dài hoặc dầu mỡ cao → giảm SRT & vớt váng mặt.`);
  }
  if (!isMBR && rising > 45) {
    notes.push(`Cảnh báo TRỒI BÙN bể lắng (${round(rising, 0)}%)! NO₃⁻=${round(NO3_eff, 1)} mg/L bị khử thành khí N₂ ở đáy bể lắng → tăng IR khử nitrat trước hoặc tăng bơm RAS.`);
  }
  if (doSet > 3.5) {
    notes.push(`Sục khí quá tay (DO=${round(doSet, 1)} mg/L): tốn điện SOTR (${round(aerationCost, 0)}$/ngày)${plant.hasAnoxic && ir > 1 ? ' và kéo oxy về ngăn thiếu khí làm giảm SDNR' : ''}.`);
  }
  if (notes.length === 0) {
    notes.push(`Vận hành ổn định! Tất cả thông số đạt QCVN với chi phí ${round(dailyCost, 0)}$/ngày.`);
  }

  const resultObj = {
    day: (state.day ?? 0) + 1,
    S_eff: round(S_eff, 1),
    NH4_eff: round(NH4_eff, 1),
    NO3_eff: round(NO3_eff, 1),
    TN_eff: round(TN_eff, 1),
    TSS_eff: round(TSS_eff, 1),
    NOx: round(NOx, 1),
    dN_denit: round(dN_denit, 1),
    alkRem: round(alkRem, 1),
    alkConsumed: round(alkConsumed, 1),
    alkRecovered: round(alkRecovered, 1),
    pH: round(pH, 2),
    X_aer: round(X_aer, 0),
    X_m,
    tmp: isMBR ? round(tmp, 1) : null,
    FM_b: round(FM_b, 2),
    srtMinAOB: round(srtMinAOB, 1),
    aobWashout,
    Ro_C_kg: round(Ro_C_kg, 0),
    Ro_N_kg: round(Ro_N_kg, 0),
    Ro_net_kg: round(Ro_net_kg, 0),
    O2_credit_kg: round(O2_credit_kg, 0),
    sotr_kg: round(sotr_kg, 0),
    sdnr_adj: round(sdnr_adj, 3),
    svi: round(svi, 0),
    foam: round(foam, 0),
    rising: round(rising, 0),
    dailyCost: round(dailyCost, 0),
    totalCost: round((state.totalCost ?? 0) + dailyCost, 0),
    checks,
    allCompliant,
    compliantDays: (state.compliantDays ?? 0) + (allCompliant ? 1 : 0),
    notes,
    lastControls: { srt, doSet, ir, alkDose, intervention },
  };

  resultObj.microDiagnosis = getMicroscopeProfile(resultObj);
  return resultObj;
}

/**
 * Pure real-time preview interpolation between previous day state and simulated target state.
 * Used by UI to animate gauges, sparklines, and microscope view smoothly across a day (0..1).
 */
export function previewLiveState(prevState, controls, influent, plant, progress01) {
  const target = simulateDay(prevState, controls, influent, plant);
  const u = clamp(Number(progress01) || 0, 0, 1);
  const t = u * u * (3 - 2 * u); // smoothstep easing
  const isMBR = plant.mode === 'mbr';
  const hasPrev = prevState && prevState.S_eff != null;

  const baseNH4 = hasPrev ? prevState.NH4_eff : (plant.targets?.NH4 != null ? 4.5 : 10.0);
  const baseNO3 = hasPrev ? prevState.NO3_eff : (plant.hasAnoxic ? 12.0 : 18.0);
  const baseXaer = hasPrev ? prevState.X_aer : 2800;
  const baseR = plant.R_ras ?? (isMBR ? 3.5 : 0.5);

  const base = {
    S_eff: hasPrev ? prevState.S_eff : 18.0,
    NH4_eff: baseNH4,
    NO3_eff: baseNO3,
    TN_eff: hasPrev ? prevState.TN_eff : round(baseNH4 + baseNO3 + 1.5, 1),
    TSS_eff: hasPrev ? prevState.TSS_eff : (isMBR ? 1.5 : 18.0),
    alkRem: hasPrev ? prevState.alkRem : (influent.alkIn ?? 150),
    pH: prevState?.pH ?? 7.0,
    svi: prevState?.svi ?? 105,
    foam: prevState?.foam ?? 10,
    rising: prevState?.rising ?? 0,
    tmp: isMBR ? (prevState?.tmp ?? 14) : null,
    X_aer: baseXaer,
    X_m: isMBR ? (prevState?.X_m ?? round((baseXaer * (1 + baseR)) / Math.max(0.5, baseR), 0)) : null,
    Ro_net_kg: hasPrev ? prevState.Ro_net_kg : round(target.Ro_net_kg * 0.85, 0),
    O2_credit_kg: hasPrev ? prevState.O2_credit_kg : 0,
    srtMinAOB: hasPrev ? prevState.srtMinAOB : target.srtMinAOB,
    dN_denit: hasPrev ? prevState.dN_denit : 0,
    sdnr_adj: hasPrev ? prevState.sdnr_adj : target.sdnr_adj,
    dailyCost: hasPrev ? prevState.dailyCost : round(target.dailyCost * 0.8, 0),
  };

  const lerp = (a, b, digits) => round(a + (b - a) * t, digits);

  const live = {
    progress: round(u, 3),
    day: target.day,
    S_eff: lerp(base.S_eff, target.S_eff, 1),
    NH4_eff: lerp(base.NH4_eff, target.NH4_eff, 1),
    NO3_eff: lerp(base.NO3_eff, target.NO3_eff, 1),
    TN_eff: lerp(base.TN_eff, target.TN_eff, 1),
    TSS_eff: lerp(base.TSS_eff, target.TSS_eff, 1),
    alkRem: lerp(base.alkRem, target.alkRem, 1),
    pH: lerp(base.pH, target.pH, 2),
    svi: lerp(base.svi, target.svi, 0),
    foam: lerp(base.foam, target.foam, 0),
    rising: lerp(base.rising, target.rising, 0),
    tmp: isMBR && target.tmp != null ? lerp(base.tmp, target.tmp, 1) : null,
    X_aer: lerp(base.X_aer, target.X_aer, 0),
    X_m: isMBR && target.X_m != null ? lerp(base.X_m, target.X_m, 0) : null,
    Ro_net_kg: lerp(base.Ro_net_kg, target.Ro_net_kg, 0),
    O2_credit_kg: lerp(base.O2_credit_kg, target.O2_credit_kg, 0),
    srtMinAOB: lerp(base.srtMinAOB, target.srtMinAOB, 1),
    dN_denit: lerp(base.dN_denit, target.dN_denit, 1),
    sdnr_adj: lerp(base.sdnr_adj, target.sdnr_adj, 3),
    dailyCost: lerp(base.dailyCost, target.dailyCost, 0),
    checks: target.checks,
    allCompliant: target.allCompliant,
    aobWashout: target.aobWashout,
    target,
  };

  live.microDiagnosis = getMicroscopeProfile({
    svi: live.svi,
    foam: live.foam,
    rising: live.rising,
    pH: live.pH,
    aobWashout: live.aobWashout,
    tmp: live.tmp,
  });

  return live;
}
