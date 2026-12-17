// =========================================================================
// MapleStory 'Goldrich Secret Vault' (골드리치의 비밀금고)
// Optimal Number Recommendation, Empirical Density Inference & Self-Refining Engine
// =========================================================================
(function (global) {
  "use strict";

  const MIN_NUM = 1;
  const MAX_NUM = 9999999;
  const MAX_TICKETS = 15;
  const EVENT_START_DATE = "2026-12-17"; // 2026 Winter Event Launch (Thu KST)

  const VAULT_SPECS = {
    gold: {
      id: "gold",
      name: "황금 금고",
      cycleLabel: "일간 (매일 00:00 ~ 23:59)",
      winRankCut: 1000,
      maxTickets: MAX_TICKETS,
      accent: "#fbbf24",
      // Calibrated baseline anchored on live server Round 1 (2,025 ~ 10,326)
      prior: {
        aggressive: [4500, 6999],
        core: [7000, 10800],
        insurance: [10801, 13800],
        estMin: 2025,
        estMedian: 7993,
        estMax: 10326,
      },
    },
    diamond: {
      id: "diamond",
      name: "다이아 금고",
      cycleLabel: "주간 (목 00:00 ~ 수 23:59)",
      winRankCut: 23,
      maxTickets: MAX_TICKETS,
      accent: "#38bdf8",
      // Tighter weekly top-23 cut theoretical prior
      prior: {
        aggressive: [15000, 29999],
        core: [30000, 75000],
        insurance: [75001, 125000],
        estMin: 24000,
        estMedian: 52000,
        estMax: 80000,
      },
    },
  };

  const MEME_NUMBERS = new Set([
    42, 69, 77, 88, 99, 100, 111, 119, 123, 222, 333, 365, 404, 420, 444, 486,
    518, 555, 666, 777, 888, 999, 1000, 1004, 1234, 1337, 1414, 1588, 1990, 2000,
    2024, 2025, 2026, 2027, 2580, 3333, 4444, 4885, 5050, 5555, 6666, 6969, 7777,
    7942, 8282, 8888, 9999, 10000, 10004, 12345, 13579, 24680, 54321, 69696,
    77777, 82828, 99999, 100000, 100400, 123456, 654321, 777777, 888888, 999999,
    1000000, 1234567, 7654321, 7777777, 9999999,
  ]);

  function clampNum(n) {
    const v = Math.floor(Number(n));
    if (!Number.isFinite(v)) return MIN_NUM;
    return Math.max(MIN_NUM, Math.min(MAX_NUM, v));
  }

  function quantile(sortedArr, q) {
    if (!sortedArr || !sortedArr.length) return 0;
    const pos = (sortedArr.length - 1) * q;
    const base = Math.floor(pos);
    const rest = pos - base;
    if (sortedArr[base + 1] !== undefined) {
      return Math.round(sortedArr[base] + rest * (sortedArr[base + 1] - sortedArr[base]));
    }
    return sortedArr[base];
  }

  // ---------- KST Date & Round Info ----------

  function getKstNowParts(nowUtcMs) {
    const kstMs = (nowUtcMs || Date.now()) + 9 * 3600 * 1000;
    const kst = new Date(kstMs);
    return {
      kstMs,
      y: kst.getUTCFullYear(),
      m: kst.getUTCMonth(),
      d: kst.getUTCDate(),
      dow: kst.getUTCDay(),
    };
  }

  function formatYmd(y, mZeroIdx, d) {
    const dt = new Date(Date.UTC(y, mZeroIdx, d));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(dt.getUTCDate()).padStart(2, "0");
    return `${yy}-${mm}-${dd}`;
  }

  function diffDaysYmd(startYmd, endYmd) {
    const [y1, m1, d1] = startYmd.split("-").map(Number);
    const [y2, m2, d2] = endYmd.split("-").map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  }

  function getVaultRoundInfo(vaultType, nowUtcMs) {
    const type = vaultType === "diamond" ? "diamond" : "gold";
    const spec = VAULT_SPECS[type];
    const { kstMs, y, m, d, dow } = getKstNowParts(nowUtcMs);

    if (type === "gold") {
      const todayYmd = formatYmd(y, m, d);
      const roundNo = Math.max(1, diffDaysYmd(EVENT_START_DATE, todayYmd) + 1);
      const nextEnd = Date.UTC(y, m, d + 1, 0, 0, 0);
      const remSec = Math.max(0, Math.floor((nextEnd - kstMs) / 1000));
      const hh = String(Math.floor(remSec / 3600)).padStart(2, "0");
      const mm = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
      const ss = String(remSec % 60).padStart(2, "0");
      return {
        vaultType: "gold",
        roundKey: `G-${todayYmd}`,
        roundNo,
        roundLabel: `황금 ${roundNo}라운드`,
        dateLabel: todayYmd,
        periodLabel: `${todayYmd} 00:00 ~ 23:59`,
        remainingSeconds: remSec,
        remainingText: `${hh}:${mm}:${ss}`,
        winRankCut: spec.winRankCut,
        maxTickets: spec.maxTickets,
      };
    }

    const daysSinceThu = (dow - 4 + 7) % 7;
    const weekStartYmd = formatYmd(y, m, d - daysSinceThu);
    const weekEndYmd = formatYmd(y, m, d - daysSinceThu + 6);
    const roundNo = Math.max(1, Math.floor(diffDaysYmd(EVENT_START_DATE, weekStartYmd) / 7) + 1);

    let daysToNextThu = (4 - dow + 7) % 7;
    if (daysToNextThu === 0) daysToNextThu = 7;
    const nextEnd = Date.UTC(y, m, d + daysToNextThu, 0, 0, 0);
    const remSec = Math.max(0, Math.floor((nextEnd - kstMs) / 1000));
    const dd = Math.floor(remSec / 86400);
    const hh = String(Math.floor((remSec % 86400) / 3600)).padStart(2, "0");
    const mm = String(Math.floor((remSec % 3600) / 60)).padStart(2, "0");
    const ss = String(remSec % 60).padStart(2, "0");

    return {
      vaultType: "diamond",
      roundKey: `D-${weekStartYmd}`,
      roundNo,
      roundLabel: `다이아 ${roundNo}주차`,
      dateLabel: weekStartYmd,
      periodLabel: `${weekStartYmd}(목) ~ ${weekEndYmd}(수)`,
      remainingSeconds: remSec,
      remainingText: `${dd}일 ${hh}:${mm}:${ss}`,
      winRankCut: spec.winRankCut,
      maxTickets: spec.maxTickets,
    };
  }

  // ---------- Anti-Bias Human Psychology Filter ----------

  function isDatePattern(num) {
    const s = String(num);
    if (num >= 1950 && num <= 2035) return true;
    if (s.length === 4) {
      const mm = parseInt(s.slice(0, 2), 10);
      const dd = parseInt(s.slice(2, 4), 10);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return true;
    }
    if (s.length === 6) {
      const mm = parseInt(s.slice(2, 4), 10);
      const dd = parseInt(s.slice(4, 6), 10);
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) return true;
    }
    if (s.length >= 5) {
      if (/(19[6-9]\d|20[0-2]\d)/.test(s)) return true;
    }
    return false;
  }

  function isSequentialPattern(num) {
    const s = String(num);
    if (s.length < 3) return false;
    let inc = 1;
    let dec = 1;
    for (let i = 1; i < s.length; i++) {
      const diff = s.charCodeAt(i) - s.charCodeAt(i - 1);
      if (diff === 1) {
        inc++;
        dec = 1;
      } else if (diff === -1) {
        dec++;
        inc = 1;
      } else {
        inc = 1;
        dec = 1;
      }
      if (inc >= 3 || dec >= 3) return true;
    }
    return false;
  }

  function isRepeatPattern(num) {
    const s = String(num);
    if (/(\d)\1\1/.test(s)) return true;
    if (s.length >= 4 && /^(\d\d)\1+$/.test(s)) return true;
    if (s.length >= 4 && s === s.split("").reverse().join("")) return true;
    if (s.length >= 5 && new Set(s.split("")).size <= 2) return true;
    return false;
  }

  function evaluateAntiBias(num, opts) {
    const o = {
      avoidDate: true,
      avoidRoundEnd: true,
      avoidRepeat: true,
      avoidSequential: true,
      avoidMeme: true,
      ...(opts || {}),
    };
    const reasons = [];
    let penalty = 0;

    if (o.avoidRoundEnd && (num % 10 === 0 || num % 10 === 5)) {
      reasons.push("끝자리 0/5");
      penalty += 0.4;
    }
    if (o.avoidDate && isDatePattern(num)) {
      reasons.push("생일·연도형");
      penalty += 0.35;
    }
    if (o.avoidRepeat && isRepeatPattern(num)) {
      reasons.push("반복·대칭 숫자");
      penalty += 0.45;
    }
    if (o.avoidSequential && isSequentialPattern(num)) {
      reasons.push("연속 숫자");
      penalty += 0.35;
    }
    if (o.avoidMeme && MEME_NUMBERS.has(num)) {
      reasons.push("밈·인기 숫자");
      penalty += 0.5;
    }

    return {
      passed: reasons.length === 0,
      penalty: Math.min(1, penalty),
      reasons,
    };
  }

  // ---------- Winning Number List Text Parser ----------

  function parseWinningNumbersText(rawText) {
    const str = String(rawText || "").trim();
    if (!str) {
      return { valid: false, count: 0, numbers: [], min: 0, median: 0, max: 0, p25: 0, p75: 0, error: "" };
    }
    const cleaned = str
      .replace(/\b\d+\s*(?:위|등|번째)\s*[:)\-.\s]*/g, " ")
      .replace(/#\d+\s*[:)\-.\s]*/g, " ")
      .replace(/(\d),(?=\d{3}\b)/g, "$1");

    const matches = cleaned.match(/\d+/g) || [];
    const unique = Array.from(
      new Set(
        matches
          .map((m) => parseInt(m, 10))
          .filter((n) => Number.isFinite(n) && n >= MIN_NUM && n <= MAX_NUM)
      )
    ).sort((a, b) => a - b);

    if (unique.length === 0) {
      return {
        valid: false,
        count: 0,
        numbers: [],
        min: 0,
        median: 0,
        max: 0,
        p25: 0,
        p75: 0,
        error: "유효한 1 ~ 9,999,999 범위의 숫자를 찾지 못했습니다.",
      };
    }

    return {
      valid: true,
      count: unique.length,
      numbers: unique,
      min: unique[0],
      p25: quantile(unique, 0.25),
      median: quantile(unique, 0.5),
      p75: quantile(unique, 0.75),
      max: unique[unique.length - 1],
      error: "",
    };
  }

  // ---------- Empirical Winning Density & Last-Digit Analyzer ----------

  /**
   * Analyzes real extracted winning numbers to compute:
   * - Bucket winning probability density (winRatePct = winners / bucketWidth * 100)
   * - Peak win-density bucket & recommended high-density window
   * - Empirical last-digit (0~9) win distribution & relative weights
   */
  function analyzeEmpiricalDensity(rawNumbers, roundCountForRate) {
    const nums = Array.from(
      new Set((rawNumbers || []).map((x) => Math.floor(Number(x))).filter((n) => n >= MIN_NUM && n <= MAX_NUM))
    ).sort((a, b) => a - b);

    if (nums.length < 5) {
      return {
        hasDensity: false,
        sampleCount: nums.length,
        min: nums[0] || 0,
        q25: 0,
        median: 0,
        q75: 0,
        max: nums[nums.length - 1] || 0,
        bucketSize: 1000,
        buckets: [],
        peakBucket: null,
        lastDigits: [],
        lastDigitWeights: new Array(10).fill(1),
        topLastDigits: [],
        lowLastDigits: [],
      };
    }

    const min = nums[0];
    const max = nums[nums.length - 1];
    const span = Math.max(100, max - min);
    const divisorRounds = Math.max(1, Number(roundCountForRate) || 1);

    // Pick crisp human-readable bucket size (500 / 1000 / 2000 / 5000 / 10000)
    let bucketSize = 1000;
    if (span <= 3000) bucketSize = 500;
    else if (span <= 14000) bucketSize = 1000;
    else if (span <= 30000) bucketSize = 2500;
    else if (span <= 80000) bucketSize = 5000;
    else bucketSize = 10000;

    const startB = Math.floor(min / bucketSize) * bucketSize;
    const buckets = [];
    for (let lo = startB; lo <= max; lo += bucketSize) {
      const hi = Math.min(max, lo + bucketSize - 1);
      const effLo = Math.max(min, lo);
      const width = Math.max(1, hi - effLo + 1);
      // Count numbers in [lo, hi]
      let count = 0;
      for (const n of nums) {
        if (n >= lo && n <= hi) count++;
      }
      const winRatePct = Math.min(100, Math.round((count / (width * divisorRounds)) * 1000) / 10);
      buckets.push({
        lo: effLo,
        hi,
        label: `${Math.floor(lo / 1000) >= 1 ? `${(lo / 1000).toFixed(lo % 1000 === 0 ? 0 : 1)}k` : lo}`,
        rangeLabel: `${effLo.toLocaleString()}~${hi.toLocaleString()}`,
        count,
        width,
        winRatePct,
      });
    }

    let peakBucket = buckets[0] || null;
    for (const b of buckets) {
      if (b.winRatePct > (peakBucket?.winRatePct || -1)) peakBucket = b;
    }

    // Last-digit empirical distribution (0..9)
    const ldCounts = new Array(10).fill(0);
    for (const n of nums) ldCounts[n % 10]++;
    const avgLd = nums.length / 10;
    const lastDigits = ldCounts.map((count, digit) => ({
      digit,
      count,
      pct: Math.round((count / nums.length) * 1000) / 10,
      weight: avgLd > 0 ? Math.round((count / avgLd) * 100) / 100 : 1,
    }));
    const sortedLd = lastDigits.slice().sort((a, b) => b.count - a.count);

    return {
      hasDensity: true,
      sampleCount: nums.length,
      min,
      q25: quantile(nums, 0.25),
      median: quantile(nums, 0.5),
      q75: quantile(nums, 0.75),
      max,
      bucketSize,
      buckets,
      peakBucket,
      lastDigits,
      lastDigitWeights: lastDigits.map((d) => d.weight),
      topLastDigits: sortedLd.slice(0, 3).map((d) => d.digit),
      lowLastDigits: sortedLd.slice(-2).map((d) => d.digit),
    };
  }

  // ---------- Self-Refining Range & Feedback Model ----------

  /**
   * Computes predictive model & zones from collected historical rounds + real raw-number density.
   * - 0 rounds: Stage 1 (Theoretical baseline)
   * - 1~2 rounds with rawNumbers (>= 20): Stage 1.5 (Empirical Density Inference + Meta Shift)
   * - 3+ rounds: Stage 2 (Multi-Round Self-Refining EWMA + Empirical Density + Trend Drift)
   */
  function buildRefinedModel(vaultType, historyRounds, userEntriesByRound, options) {
    const type = vaultType === "diamond" ? "diamond" : "gold";
    const spec = VAULT_SPECS[type];
    const prior = spec.prior;
    const opts = options || {};
    const metaShiftPct = Number.isFinite(Number(opts.metaShiftPct)) ? Number(opts.metaShiftPct) : 12;

    const rounds = (Array.isArray(historyRounds) ? historyRounds : [])
      .filter((r) => r && r.vaultType === type && Number(r.minWin) > 0 && Number(r.maxWin) >= Number(r.minWin))
      .slice()
      .sort((a, b) => String(a.dateLabel || a.roundKey).localeCompare(String(b.dateLabel || b.roundKey)));

    const n = rounds.length;
    const latestRound = n > 0 ? rounds[n - 1] : null;
    const latestRaw = Array.isArray(latestRound?.rawNumbers) ? latestRound.rawNumbers : [];
    const totalRawCount = rounds.reduce((s, r) => s + (Array.isArray(r.rawNumbers) ? r.rawNumbers.length : 0), 0);
    const hasEmpiricalRaw = latestRaw.length >= 20;

    // Empirical density analysis on latest real round (and combined if multiple)
    const density = analyzeEmpiricalDensity(
      latestRaw.length >= 20 ? latestRaw : rounds.flatMap((r) => r.rawNumbers || []),
      latestRaw.length >= 20 ? 1 : Math.max(1, rounds.filter((r) => (r.rawNumbers || []).length > 0).length)
    );

    const isRefined = n >= 3 || hasEmpiricalRaw;
    let zones;
    let estMin = prior.estMin;
    let estMedian = prior.estMedian;
    let estMax = prior.estMax;
    let trendDelta = 0;
    let confidencePct = 28;
    let stageLabel = "초기 이론 단계 (기본 확률 분포)";
    let calibrationNote = `${spec.name}(상위 ${spec.winRankCut.toLocaleString()}명 컷) 기본 분포를 적용 중입니다. 종료 라운드 캡쳐본을 OCR 작업 시트에 등록하면 실측 밀도 추론이 즉시 활성화됩니다.`;

    if (n >= 3) {
      // Multi-round EWMA (recency weight 1.45^i) + trend drift
      let wSum = 0;
      let wMin = 0;
      let wMed = 0;
      let wMax = 0;
      let wQ35 = 0;
      for (let i = 0; i < n; i++) {
        const w = Math.pow(1.45, i);
        const r = rounds[i];
        const rMin = Number(r.minWin);
        const rMax = Number(r.maxWin);
        const rMed = Number(r.medianWin) > 0 ? Number(r.medianWin) : Math.round((rMin + rMax) / 2);
        const rawSorted = Array.isArray(r.rawNumbers) && r.rawNumbers.length >= 10 ? r.rawNumbers.slice().sort((a, b) => a - b) : null;
        const rQ35 = rawSorted ? quantile(rawSorted, 0.35) : Math.round(rMin + (rMed - rMin) * 0.65);
        wMin += rMin * w;
        wMed += rMed * w;
        wMax += rMax * w;
        wQ35 += rQ35 * w;
        wSum += w;
      }
      wMin = Math.round(wMin / wSum);
      wMed = Math.round(wMed / wSum);
      wMax = Math.round(wMax / wSum);
      wQ35 = Math.round(wQ35 / wSum);

      const splitIdx = Math.max(1, n - 2);
      const earlyAvgMax = rounds.slice(0, splitIdx).reduce((s, r) => s + Number(r.maxWin), 0) / splitIdx;
      const recentAvgMax = rounds.slice(splitIdx).reduce((s, r) => s + Number(r.maxWin), 0) / (n - splitIdx);
      trendDelta = Math.round(recentAvgMax - earlyAvgMax);
      const driftShift = Math.round(trendDelta * 0.4);

      const coreLow = clampNum(wQ35 + driftShift);
      const coreHigh = clampNum(wMax + driftShift);
      const span = Math.max(1500, coreHigh - coreLow);

      zones = {
        aggressive: [clampNum(Math.max(1, wMin + Math.round(driftShift * 0.5))), clampNum(Math.max(10, coreLow - 1))],
        core: [coreLow, Math.max(coreLow + 500, coreHigh)],
        insurance: [clampNum(coreHigh + 1), clampNum(Math.round(coreHigh + span * 0.48))],
      };

      estMin = clampNum(wMin + Math.round(driftShift * 0.5));
      estMedian = clampNum(wMed + driftShift);
      estMax = clampNum(wMax + driftShift);

      const rawBonus = totalRawCount >= 500 ? 6 : totalRawCount >= 100 ? 3 : 0;
      confidencePct = Math.min(97, Math.round(62 + Math.min(28, n * 4.8) + rawBonus));
      stageLabel = `다중 라운드 자가 고도화 (${n}R · ${totalRawCount > 0 ? `${totalRawCount.toLocaleString()}개 실측` : "구간 보정"})`;
      calibrationNote = `최근 ${n}라운드 실측 당첨 컷(EWMA 중앙 ${wMed.toLocaleString()}, 최대 컷 ${wMax.toLocaleString()})과 트렌드(${trendDelta >= 0 ? "+" : ""}${trendDelta.toLocaleString()})를 반영해 고확률 밀집 구간으로 자동 보정했습니다.`;
    } else if (n >= 1 && (hasEmpiricalRaw || n === 2)) {
      // Real 1~2 round Empirical Density Inference!
      // When 2 rounds exist, auto-measure actual shift; when 1 round exists, apply user metaShiftPct (default +12%)
      let shiftMult = 1 + metaShiftPct / 100;
      if (n === 2) {
        const r0 = rounds[0];
        const r1 = rounds[1];
        trendDelta = Number(r1.maxWin) - Number(r0.maxWin);
        const obsMult = Number(r1.maxWin) / Math.max(1, Number(r0.maxWin));
        shiftMult = 1 + Math.max(-0.2, Math.min(0.4, (obsMult - 1) * 0.6));
      } else {
        trendDelta = Math.round(Number(latestRound.maxWin) * (shiftMult - 1));
      }

      const rMin = Number(latestRound.minWin);
      const rMed = Number(latestRound.medianWin) || Math.round((rMin + Number(latestRound.maxWin)) / 2);
      const rMax = Number(latestRound.maxWin);
      // In LUPI games, win rate rises monotonically up to the cut!
      // Core Sweet Spot focuses on the high-win-rate upper half (Q35 ~ Max Cut), shifted by metaShift!
      const rawQ35 = density.hasDensity ? quantile(latestRaw.slice().sort((a, b) => a - b), 0.35) : Math.round(rMin + (rMed - rMin) * 0.7);
      const rawQ12 = density.hasDensity ? quantile(latestRaw.slice().sort((a, b) => a - b), 0.12) : rMin;

      const coreLow = clampNum(Math.round(rawQ35 * shiftMult));
      const coreHigh = clampNum(Math.round(rMax * shiftMult));
      const aggLow = clampNum(Math.max(1, Math.round(rawQ12 * shiftMult)));
      const aggHigh = clampNum(Math.max(aggLow + 200, coreLow - 1));
      const insLow = clampNum(coreHigh + 1);
      const insHigh = clampNum(Math.round(coreHigh + Math.max(1200, (coreHigh - coreLow) * 0.55)));

      zones = {
        aggressive: [aggLow, aggHigh],
        core: [coreLow, Math.max(coreLow + 500, coreHigh)],
        insurance: [insLow, insHigh],
      };

      estMin = clampNum(Math.round(rMin * shiftMult));
      estMedian = clampNum(Math.round(rMed * shiftMult));
      estMax = coreHigh;

      confidencePct = n === 2 ? (hasEmpiricalRaw ? 78 : 66) : latestRaw.length >= 500 ? 74 : 62;
      stageLabel =
        n === 1
          ? `실측 밀도 추론 활성 (1R · ${latestRaw.length.toLocaleString()}개 분석)`
          : `2라운드 트렌드 + 밀도 보정 (${totalRawCount.toLocaleString()}개)`;
      calibrationNote =
        n === 1
          ? `실측 1회차 ${latestRaw.length.toLocaleString()}개 당첨번호(최소 ${rMin.toLocaleString()} / 중앙 ${rMed.toLocaleString()} / 컷 ${rMax.toLocaleString()})의 최고 밀집 구간(${density.peakBucket ? `${density.peakBucket.rangeLabel}, 당첨률 ${density.peakBucket.winRatePct}%` : "상위 구간"})에 다음 라운드 메타 이동(${metaShiftPct >= 0 ? "+" : ""}${metaShiftPct}%)을 반영했습니다.`
          : `2개 라운드 실측 변동(${trendDelta >= 0 ? "+" : ""}${trendDelta.toLocaleString()})과 구간 밀도를 반영했습니다. 3라운드 이상 누적 시 장기 트렌드 가중 보정이 활성화됩니다.`;
    } else {
      zones = {
        aggressive: prior.aggressive.slice(),
        core: prior.core.slice(),
        insurance: prior.insurance.slice(),
      };
      if (n === 1) {
        confidencePct = 44;
        stageLabel = "초기 수집 단계 (1R 요약 · 3R+ 고도화)";
      }
    }

    const feedback = analyzeUserFeedback(rounds, userEntriesByRound || {}, estMin, estMedian, estMax, trendDelta, isRefined, density);

    return {
      vaultType: type,
      roundCount: n,
      totalRawCount,
      hasEmpiricalRaw,
      isRefined,
      stageLabel,
      confidencePct,
      metaShiftPct,
      zones,
      estMin,
      estMedian,
      estMax,
      priorZones: {
        aggressive: prior.aggressive.slice(),
        core: prior.core.slice(),
        insurance: prior.insurance.slice(),
      },
      priorMedian: prior.estMedian,
      trendDelta,
      calibrationNote,
      density,
      feedback,
      rounds,
    };
  }

  function analyzeUserFeedback(rounds, userEntriesByRound, estMin, estMedian, estMax, trendDelta, isRefined, density) {
    let evaluatedRounds = 0;
    let totalEntries = 0;
    let belowCount = 0;
    let insideCount = 0;
    let aboveCount = 0;
    let exactHits = 0;
    let signedOffsetSum = 0;

    const recentRounds = rounds.slice(-5);
    for (const r of recentRounds) {
      const entries = userEntriesByRound[r.roundKey] || r.userEntries || [];
      if (!Array.isArray(entries) || entries.length === 0) continue;
      evaluatedRounds++;
      const rMin = Number(r.minWin);
      const rMax = Number(r.maxWin);
      const rMid = Number(r.medianWin) > 0 ? Number(r.medianWin) : Math.round((rMin + rMax) / 2);
      const rawSet = Array.isArray(r.rawNumbers) && r.rawNumbers.length ? new Set(r.rawNumbers) : null;

      for (const rawNum of entries) {
        const num = Number(rawNum);
        if (!Number.isFinite(num)) continue;
        totalEntries++;
        signedOffsetSum += num - rMid;
        if (rawSet && rawSet.has(num)) exactHits++;
        if (num < rMin) belowCount++;
        else if (num > rMax) aboveCount++;
        else insideCount++;
      }
    }

    const avgOffset = totalEntries > 0 ? Math.round(signedOffsetSum / totalEntries) : 0;
    const hitRatePct = totalEntries > 0 ? Math.round((insideCount / totalEntries) * 100) : 0;

    let status = "neutral";
    let headline = "과거 응모 기록과 당첨 데이터를 함께 누적하면 오차 분석이 시작됩니다.";
    let detail =
      "캡쳐 OCR 작업 시트에서 종료된 라운드 캡쳐본을 올리면 당첨 밀도·끝자리 분포·최적 구간이 자동으로 업데이트됩니다.";

    if (totalEntries > 0) {
      const belowRatio = belowCount / totalEntries;
      const aboveRatio = aboveCount / totalEntries;

      if (belowRatio >= 0.5) {
        status = "low";
        headline = `최근 ${evaluatedRounds}라운드 당첨 컷보다 내 응모 번호가 평균 ${Math.abs(avgOffset).toLocaleString()} 낮음 → 추천 구간 상향 조정됨`;
        detail = `평가된 ${totalEntries}개 중 ${belowCount}개(${Math.round(belowRatio * 100)}%)가 최소 당첨 번호보다 낮아 중복 탈락 위험 구간에 몰렸습니다.`;
      } else if (aboveRatio >= 0.5) {
        status = "high";
        headline = `최근 ${evaluatedRounds}라운드 최대 당첨 컷보다 번호가 평균 +${Math.abs(avgOffset).toLocaleString()} 높음 → 추천 구간 하향 조정됨`;
        detail = `평가된 ${totalEntries}개 중 ${aboveCount}개(${Math.round(aboveRatio * 100)}%)가 최대 당첨 컷을 초과했습니다.`;
      } else {
        status = "good";
        headline = `최근 ${evaluatedRounds}라운드 응모 번호의 ${hitRatePct}%가 실제 당첨 밴드 내부에 적중!`;
        detail = `평균 오차 ${avgOffset >= 0 ? "+" : ""}${avgOffset.toLocaleString()} (밴드 내 ${insideCount}개 / 낮음 ${belowCount}개 / 높음 ${aboveCount}개${exactHits > 0 ? ` · 정확 일치 ${exactHits}건` : ""}).`;
      }
    } else if (density && density.hasDensity && density.peakBucket) {
      status = "refined";
      headline = `실측 ${density.sampleCount.toLocaleString()}개 분석 완료 — 최고 당첨 밀집 구간: ${density.peakBucket.rangeLabel} (당첨률 ${density.peakBucket.winRatePct}%)`;
      detail = `실측 최다 당첨 끝자리 TOP 3: [${density.topLastDigits.join(", ")}] · 최저 끝자리: [${density.lowLastDigits.join(", ")}]. 다음 라운드 예측 Sweet Spot(${estMin.toLocaleString()}~${estMax.toLocaleString()}) 중심으로 고확률 번호를 배분합니다.`;
    } else if (isRefined) {
      status = "refined";
      headline = `실측 ${rounds.length}라운드 기반 최적 예측 구간(Sweet Spot): ${estMin.toLocaleString()} ~ ${estMax.toLocaleString()}`;
      detail =
        trendDelta > 500
          ? `최근 라운드 당첨 컷이 +${trendDelta.toLocaleString()} 상승 추세입니다 → 핵심 추천 구간을 상향 보정했습니다.`
          : trendDelta < -500
          ? `최근 라운드 당첨 컷이 ${trendDelta.toLocaleString()} 하락 추세입니다 → 핵심 추천 구간을 하향 보정했습니다.`
          : `당첨 컷이 안정적으로 형성되어 있습니다. 중앙 예측값(${estMedian.toLocaleString()}) 주변에 핵심 티켓을 집중 배치했습니다.`;
    }

    return {
      evaluatedRounds,
      totalEntries,
      belowCount,
      insideCount,
      aboveCount,
      exactHits,
      avgOffset,
      hitRatePct,
      status,
      headline,
      detail,
    };
  }

  // ---------- Density-Weighted Stratified Anti-Bias Number Sampling ----------

  function sampleFromBand(low, high, excludeSet, antiBiasOpts, empiricalCtx) {
    const lo = clampNum(Math.min(low, high));
    const hi = clampNum(Math.max(low, high));
    const span = hi - lo + 1;
    const useEmp = Boolean(empiricalCtx?.useEmpiricalWeights && empiricalCtx?.density?.hasDensity);
    const ldWeights = useEmp ? empiricalCtx.density.lastDigitWeights : null;

    // If empirical last-digit data shows 0 or 5 actually outperformed average (>= 1.0),
    // respect empirical weighting when useEmpiricalWeights is ON!
    const effAntiBias = { ...(antiBiasOpts || {}) };
    if (useEmp && ldWeights && ldWeights[0] >= 1.0 && ldWeights[5] >= 1.0) {
      effAntiBias.avoidRoundEnd = false;
    }

    let bestCandidate = null;
    let bestScore = -999;

    for (let attempt = 0; attempt < 180; attempt++) {
      // Slight upward bias inside core band when win density increases toward cut
      const u = empiricalCtx?.skewUp ? Math.pow(Math.random(), 0.72) : Math.random();
      const candidate = lo + Math.min(span - 1, Math.floor(u * span));
      if (excludeSet.has(candidate)) continue;

      const check = evaluateAntiBias(candidate, effAntiBias);
      const ldBonus = ldWeights ? (ldWeights[candidate % 10] || 1) * 0.45 : 0;
      const score = (check.passed ? 1.5 : 0.5 - check.penalty) + ldBonus;

      if (score > bestScore) {
        bestScore = score;
        bestCandidate = {
          num: candidate,
          antiBias: check,
          empTag: ldWeights && ldWeights[candidate % 10] >= 1.05 ? `실측유리 끝${candidate % 10}` : "",
        };
      }
      if (check.passed && (!ldWeights || ldWeights[candidate % 10] >= 1.0)) {
        return bestCandidate;
      }
    }

    if (bestCandidate) return bestCandidate;

    for (let v = lo; v <= hi; v++) {
      if (!excludeSet.has(v)) {
        return { num: v, antiBias: evaluateAntiBias(v, effAntiBias), empTag: "" };
      }
    }
    return null;
  }

  function normalizePortfolioCounts(ratios, totalSlots) {
    const slots = Math.max(1, Math.min(MAX_TICKETS, Math.floor(Number(totalSlots) || MAX_TICKETS)));
    let a = Math.max(0, Math.floor(Number(ratios?.aggressive ?? 3)));
    let c = Math.max(0, Math.floor(Number(ratios?.core ?? 9)));
    let i = Math.max(0, Math.floor(Number(ratios?.insurance ?? 3)));
    const sum = a + c + i;
    if (sum === slots) return { aggressive: a, core: c, insurance: i };
    if (sum <= 0) {
      const agg = Math.round(slots * 0.2);
      const ins = Math.round(slots * 0.2);
      return { aggressive: agg, core: Math.max(0, slots - agg - ins), insurance: ins };
    }
    const agg = Math.floor((a / sum) * slots);
    const ins = Math.floor((i / sum) * slots);
    const core = Math.max(0, slots - agg - ins);
    return { aggressive: agg, core, insurance: ins };
  }

  function generatePortfolio(model, portfolioRatios, totalSlots, excludeNumbers, antiBiasOpts, useEmpiricalWeights) {
    const counts = normalizePortfolioCounts(portfolioRatios, totalSlots);
    const excludeSet = new Set((excludeNumbers || []).map(Number));
    const tiers = [
      { key: "aggressive", label: "저구간 공격형", count: counts.aggressive, range: model.zones.aggressive, skewUp: true },
      { key: "core", label: "핵심 밀집 예측", count: counts.core, range: model.zones.core, skewUp: true },
      { key: "insurance", label: "고구간 보험형", count: counts.insurance, range: model.zones.insurance, skewUp: false },
    ];

    const picks = [];
    for (const tier of tiers) {
      if (tier.count <= 0) continue;
      const [lo, hi] = tier.range;
      const step = Math.max(1, (hi - lo) / tier.count);
      for (let k = 0; k < tier.count; k++) {
        const subLo = Math.round(lo + k * step);
        const subHi = k === tier.count - 1 ? hi : Math.round(lo + (k + 1) * step - 1);
        const res = sampleFromBand(subLo, Math.max(subLo, subHi), excludeSet, antiBiasOpts, {
          useEmpiricalWeights: Boolean(useEmpiricalWeights),
          density: model.density,
          skewUp: tier.skewUp,
        });
        if (!res) continue;
        excludeSet.add(res.num);
        picks.push({
          num: res.num,
          tier: tier.key,
          tierLabel: tier.label,
          selected: true,
          antiBias: res.antiBias,
          empTag: res.empTag || "",
        });
      }
    }

    picks.sort((a, b) => a.num - b.num);
    return picks;
  }

  function rerollSinglePick(model, tierKey, excludeNumbers, antiBiasOpts, useEmpiricalWeights) {
    const range = model.zones[tierKey] || model.zones.core;
    const excludeSet = new Set((excludeNumbers || []).map(Number));
    const res = sampleFromBand(range[0], range[1], excludeSet, antiBiasOpts, {
      useEmpiricalWeights: Boolean(useEmpiricalWeights),
      density: model.density,
      skewUp: tierKey !== "insurance",
    });
    if (!res) return null;
    const labelMap = {
      aggressive: "저구간 공격형",
      core: "핵심 밀집 예측",
      insurance: "고구간 보험형",
    };
    return {
      num: res.num,
      tier: tierKey,
      tierLabel: labelMap[tierKey] || "핵심 밀집 예측",
      selected: true,
      antiBias: res.antiBias,
      empTag: res.empTag || "",
    };
  }

  // ---------- Simulation Dummy Data (Anchored on Real Round 1 Scale: 2k~15k) ----------

  function getSimulationPresetRounds() {
    return [
      {
        id: "sim_g_2",
        vaultType: "gold",
        roundKey: "G-2026-12-18",
        roundLabel: "황금 2R (시뮬)",
        dateLabel: "2026-12-18",
        minWin: 2418,
        medianWin: 8912,
        maxWin: 11640,
        rawNumbers: [2418, 4192, 5817, 7219, 8912, 9843, 10521, 11109, 11640],
        userEntries: [5123, 7489, 8917, 10243, 11489],
        isSimulation: true,
        memo: "시뮬레이션 2라운드 (1R 컷 10,326 학습 후 +12.7% 상향)",
      },
      {
        id: "sim_g_3",
        vaultType: "gold",
        roundKey: "G-2026-12-19",
        roundLabel: "황금 3R (시뮬)",
        dateLabel: "2026-12-19",
        minWin: 2891,
        medianWin: 9640,
        maxWin: 12480,
        rawNumbers: [2891, 4823, 6612, 8194, 9640, 10618, 11492, 12017, 12480],
        userEntries: [6219, 8417, 9812, 11346, 12193],
        isSimulation: true,
        memo: "시뮬레이션 3라운드 (주말 참여 증가, 다중 트렌드 활성)",
      },
      {
        id: "sim_g_4",
        vaultType: "gold",
        roundKey: "G-2026-12-20",
        roundLabel: "황금 4R (시뮬)",
        dateLabel: "2026-12-20",
        minWin: 3127,
        medianWin: 10120,
        maxWin: 13150,
        rawNumbers: [3127, 5219, 7184, 8819, 10120, 11243, 12109, 12743, 13150],
        userEntries: [7419, 9213, 10489, 11927, 12941],
        isSimulation: true,
        memo: "시뮬레이션 4라운드 (컷 안정화 구간)",
      },
      {
        id: "sim_d_1",
        vaultType: "diamond",
        roundKey: "D-2026-12-17",
        roundLabel: "다이아 1주 (시뮬)",
        dateLabel: "2026-12-17",
        minWin: 28419,
        medianWin: 54812,
        maxWin: 81429,
        rawNumbers: [28419, 36912, 45817, 54812, 64921, 73819, 81429],
        userEntries: [22419, 41892, 58127, 74219],
        isSimulation: true,
        memo: "시뮬레이션 다이아 1주차",
      },
      {
        id: "sim_d_2",
        vaultType: "diamond",
        roundKey: "D-2026-12-24",
        roundLabel: "다이아 2주 (시뮬)",
        dateLabel: "2026-12-24",
        minWin: 32917,
        medianWin: 61489,
        maxWin: 91243,
        rawNumbers: [32917, 42819, 51923, 61489, 72418, 82917, 91243],
        userEntries: [29418, 49123, 64819, 84217],
        isSimulation: true,
        memo: "시뮬레이션 다이아 2주차",
      },
      {
        id: "sim_d_3",
        vaultType: "diamond",
        roundKey: "D-2026-12-31",
        roundLabel: "다이아 3주 (시뮬)",
        dateLabel: "2026-12-31",
        minWin: 36412,
        medianWin: 67912,
        maxWin: 98417,
        rawNumbers: [36412, 47129, 57819, 67912, 79412, 89217, 98417],
        userEntries: [38129, 56418, 72819, 91427],
        isSimulation: true,
        memo: "시뮬레이션 다이아 3주차 (고도화 활성)",
      },
    ];
  }

  const api = {
    MIN_NUM,
    MAX_NUM,
    MAX_TICKETS,
    EVENT_START_DATE,
    VAULT_SPECS,
    clampNum,
    quantile,
    getVaultRoundInfo,
    evaluateAntiBias,
    parseWinningNumbersText,
    analyzeEmpiricalDensity,
    buildRefinedModel,
    normalizePortfolioCounts,
    generatePortfolio,
    rerollSinglePick,
    getSimulationPresetRounds,
  };

  global.GoldrichEngine = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
