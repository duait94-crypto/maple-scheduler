// =========================================================================
// MapleStory 'Goldrich Secret Vault' Round Data Store & Backup Utility
// Depends on: window.GoldrichEngine, window.GoldrichSeedData (optional)
// =========================================================================
(function (global) {
  "use strict";

  const STORAGE_KEY_FALLBACK = "maple_scheduler_goldrich_v1";

  function getSeedRecords() {
    if (global.GoldrichSeedData && global.GoldrichSeedData.ROUND1_GOLD_RECORD) {
      return [
        {
          ...global.GoldrichSeedData.ROUND1_GOLD_RECORD,
          rawNumbers: global.GoldrichSeedData.ROUND1_GOLD_RECORD.rawNumbers.slice(),
          userEntries: [],
        },
      ];
    }
    return [];
  }

  function createDefaultState() {
    return {
      activeVault: "gold", // "gold" | "diamond"
      activeSubTab: "dashboard", // "dashboard" | "worksheet"
      metaShiftPct: 12, // Next-round meta shift % when 1 real round exists (-20..40)
      useEmpiricalWeights: true, // Use empirical density & last-digit weights from real captures
      portfolio: {
        aggressive: 3,
        core: 9,
        insurance: 3,
      },
      antiBias: {
        avoidDate: true,
        avoidRoundEnd: true,
        avoidRepeat: true,
        avoidSequential: true,
        avoidMeme: true,
      },
      entriesByRound: {},
      historyRounds: getSeedRecords(),
      dismissedSeedIds: [],
      piggyBankCheckedDate: "",
    };
  }

  function normalizeState(raw) {
    const def = createDefaultState();
    if (!raw || typeof raw !== "object") return def;

    const activeVault = raw.activeVault === "diamond" ? "diamond" : "gold";
    const activeSubTab = raw.activeSubTab === "worksheet" ? "worksheet" : "dashboard";
    const metaShiftPct = Number.isFinite(Number(raw.metaShiftPct))
      ? Math.max(-20, Math.min(40, Math.round(Number(raw.metaShiftPct))))
      : def.metaShiftPct;
    const useEmpiricalWeights = raw.useEmpiricalWeights !== false;

    const pRaw = raw.portfolio && typeof raw.portfolio === "object" ? raw.portfolio : {};
    const agg = Math.max(0, Math.min(15, Math.floor(Number(pRaw.aggressive ?? def.portfolio.aggressive))));
    const core = Math.max(0, Math.min(15, Math.floor(Number(pRaw.core ?? def.portfolio.core))));
    const ins = Math.max(0, Math.min(15, Math.floor(Number(pRaw.insurance ?? def.portfolio.insurance))));

    const abRaw = raw.antiBias && typeof raw.antiBias === "object" ? raw.antiBias : {};
    const antiBias = {
      avoidDate: abRaw.avoidDate !== false,
      avoidRoundEnd: abRaw.avoidRoundEnd !== false,
      avoidRepeat: abRaw.avoidRepeat !== false,
      avoidSequential: abRaw.avoidSequential !== false,
      avoidMeme: abRaw.avoidMeme !== false,
    };

    const entriesByRound = {};
    if (raw.entriesByRound && typeof raw.entriesByRound === "object") {
      for (const [k, arr] of Object.entries(raw.entriesByRound)) {
        if (!Array.isArray(arr)) continue;
        const clean = Array.from(
          new Set(
            arr
              .map((x) => Math.floor(Number(x)))
              .filter((n) => Number.isFinite(n) && n >= 1 && n <= 9999999)
          )
        )
          .slice(0, 15)
          .sort((a, b) => a - b);
        if (clean.length) entriesByRound[k] = clean;
      }
    }

    const dismissedSeedIds = Array.isArray(raw.dismissedSeedIds)
      ? raw.dismissedSeedIds.map(String)
      : [];

    const historyRounds = Array.isArray(raw.historyRounds)
      ? raw.historyRounds
          .filter((r) => r && (r.vaultType === "gold" || r.vaultType === "diamond") && Number(r.minWin) > 0 && Number(r.maxWin) >= Number(r.minWin))
          .map((r) => ({
            id: String(r.id || `${r.vaultType}_${r.roundKey || Date.now()}`),
            vaultType: r.vaultType,
            roundKey: String(r.roundKey || `${r.vaultType === "diamond" ? "D" : "G"}-${r.dateLabel || ""}`),
            roundLabel: String(r.roundLabel || r.roundKey || "라운드"),
            dateLabel: String(r.dateLabel || ""),
            minWin: Math.floor(Number(r.minWin)),
            medianWin:
              Number(r.medianWin) > 0
                ? Math.floor(Number(r.medianWin))
                : Math.round((Number(r.minWin) + Number(r.maxWin)) / 2),
            maxWin: Math.floor(Number(r.maxWin)),
            rawNumbers: Array.isArray(r.rawNumbers)
              ? r.rawNumbers.map((x) => Math.floor(Number(x))).filter((n) => n >= 1 && n <= 9999999).slice(0, 1200)
              : [],
            userEntries: Array.isArray(r.userEntries)
              ? r.userEntries.map((x) => Math.floor(Number(x))).filter((n) => n >= 1 && n <= 9999999)
              : [],
            isSimulation: Boolean(r.isSimulation),
            isPreloaded: Boolean(r.isPreloaded),
            memo: String(r.memo || ""),
            savedAt: String(r.savedAt || ""),
          }))
      : [];

    // Ensure preloaded Round 1 real dataset is present unless explicitly dismissed or already saved
    for (const seed of getSeedRecords()) {
      const alreadyExists = historyRounds.some(
        (r) => r.id === seed.id || (r.vaultType === seed.vaultType && r.roundKey === seed.roundKey)
      );
      if (!alreadyExists && !dismissedSeedIds.includes(seed.id)) {
        historyRounds.unshift(seed);
      }
    }

    return {
      activeVault,
      activeSubTab,
      metaShiftPct,
      useEmpiricalWeights,
      portfolio: { aggressive: agg, core, insurance: ins },
      antiBias,
      entriesByRound,
      historyRounds,
      dismissedSeedIds,
      piggyBankCheckedDate: String(raw.piggyBankCheckedDate || ""),
    };
  }

  function getEntriesForRound(storeState, roundKey) {
    const arr = storeState?.entriesByRound?.[roundKey];
    return Array.isArray(arr) ? arr.slice() : [];
  }

  function addEntriesToRound(storeState, roundKey, candidateNums) {
    const existing = getEntriesForRound(storeState, roundKey);
    const existingSet = new Set(existing);
    const added = [];
    const duplicates = [];
    const rejectedCapacity = [];
    const invalid = [];

    for (const raw of candidateNums || []) {
      const n = Math.floor(Number(raw));
      if (!Number.isFinite(n) || n < 1 || n > 9999999) {
        invalid.push(raw);
        continue;
      }
      if (existingSet.has(n)) {
        duplicates.push(n);
        continue;
      }
      if (existing.length >= 15) {
        rejectedCapacity.push(n);
        continue;
      }
      existing.push(n);
      existingSet.add(n);
      added.push(n);
    }

    existing.sort((a, b) => a - b);
    if (!storeState.entriesByRound || typeof storeState.entriesByRound !== "object") {
      storeState.entriesByRound = {};
    }
    storeState.entriesByRound[roundKey] = existing;

    return { entries: existing, added, duplicates, rejectedCapacity, invalid };
  }

  function removeEntryFromRound(storeState, roundKey, targetNum) {
    const existing = getEntriesForRound(storeState, roundKey).filter((n) => n !== Number(targetNum));
    if (existing.length) {
      storeState.entriesByRound[roundKey] = existing;
    } else if (storeState.entriesByRound) {
      delete storeState.entriesByRound[roundKey];
    }
    return existing;
  }

  function clearEntriesForRound(storeState, roundKey) {
    if (storeState.entriesByRound) {
      delete storeState.entriesByRound[roundKey];
    }
  }

  function upsertHistoryRound(storeState, record) {
    if (!Array.isArray(storeState.historyRounds)) storeState.historyRounds = [];
    const minWin = Math.floor(Number(record.minWin));
    const maxWin = Math.floor(Number(record.maxWin));
    if (!Number.isFinite(minWin) || !Number.isFinite(maxWin) || minWin < 1 || maxWin > 9999999 || maxWin < minWin) {
      return { ok: false, error: "최소값과 최대 당첨 컷을 1 ~ 9,999,999 범위(최소 ≤ 최대)로 입력해주세요." };
    }
    const medianWin =
      Number(record.medianWin) > 0 && Number(record.medianWin) >= minWin && Number(record.medianWin) <= maxWin
        ? Math.floor(Number(record.medianWin))
        : Math.round((minWin + maxWin) / 2);

    const vaultType = record.vaultType === "diamond" ? "diamond" : "gold";
    const dateLabel = String(record.dateLabel || "").trim();
    const roundKey =
      String(record.roundKey || "").trim() ||
      `${vaultType === "diamond" ? "D" : "G"}-${dateLabel || Date.now()}`;
    const linkedEntries =
      Array.isArray(record.userEntries) && record.userEntries.length
        ? record.userEntries
        : getEntriesForRound(storeState, roundKey);

    const cleanRaw = Array.isArray(record.rawNumbers)
      ? Array.from(
          new Set(record.rawNumbers.map((x) => Math.floor(Number(x))).filter((n) => n >= 1 && n <= 9999999))
        )
          .sort((a, b) => a - b)
          .slice(0, 1200)
      : [];

    const cleanRec = {
      id: String(record.id || `${vaultType}_${roundKey}`),
      vaultType,
      roundKey,
      roundLabel: String(record.roundLabel || roundKey).trim(),
      dateLabel,
      minWin,
      medianWin,
      maxWin,
      rawNumbers: cleanRaw,
      userEntries: linkedEntries,
      isSimulation: Boolean(record.isSimulation),
      isPreloaded: Boolean(record.isPreloaded),
      memo: String(record.memo || "").trim(),
      savedAt: new Date().toISOString(),
    };

    const idx = storeState.historyRounds.findIndex(
      (r) => r.id === cleanRec.id || (r.vaultType === cleanRec.vaultType && r.roundKey === cleanRec.roundKey)
    );
    if (idx >= 0) {
      storeState.historyRounds[idx] = cleanRec;
    } else {
      storeState.historyRounds.push(cleanRec);
    }

    return { ok: true, record: cleanRec };
  }

  function deleteHistoryRound(storeState, id) {
    if (!Array.isArray(storeState.historyRounds)) return;
    const target = storeState.historyRounds.find((r) => r.id === id);
    if (target && target.isPreloaded) {
      if (!Array.isArray(storeState.dismissedSeedIds)) storeState.dismissedSeedIds = [];
      if (!storeState.dismissedSeedIds.includes(id)) storeState.dismissedSeedIds.push(id);
    }
    storeState.historyRounds = storeState.historyRounds.filter((r) => r.id !== id);
  }

  function restoreRound1Seed(storeState) {
    const seeds = getSeedRecords();
    if (!seeds.length) return false;
    storeState.dismissedSeedIds = (storeState.dismissedSeedIds || []).filter((id) => !seeds.some((s) => s.id === id));
    for (const seed of seeds) {
      upsertHistoryRound(storeState, seed);
    }
    return true;
  }

  function hasSimulationData(storeState) {
    return Array.isArray(storeState?.historyRounds) && storeState.historyRounds.some((r) => r.isSimulation);
  }

  function injectSimulationData(storeState) {
    const Engine = global.GoldrichEngine;
    if (!Engine) return 0;
    const presets = Engine.getSimulationPresetRounds();
    storeState.historyRounds = (storeState.historyRounds || []).filter((r) => !r.isSimulation);
    for (const p of presets) {
      storeState.historyRounds.push({ ...p, savedAt: new Date().toISOString() });
    }
    return presets.length;
  }

  function removeSimulationData(storeState) {
    const before = (storeState.historyRounds || []).length;
    storeState.historyRounds = (storeState.historyRounds || []).filter((r) => !r.isSimulation);
    return before - storeState.historyRounds.length;
  }

  function buildExportPayload(storeState) {
    return {
      app: "MapleScheduler_GoldrichVault",
      version: 2,
      exported_at: new Date().toISOString(),
      goldrich: normalizeState(storeState),
    };
  }

  function parseImportPayload(jsonText) {
    const data = JSON.parse(String(jsonText || ""));
    if (!data || typeof data !== "object") {
      throw new Error("올바른 JSON 형식이 아닙니다.");
    }
    const raw = data.goldrich || data.extras?.goldrich || (data.historyRounds ? data : null);
    if (!raw || typeof raw !== "object") {
      throw new Error("골드리치의 비밀금고 백업 데이터를 찾을 수 없습니다.");
    }
    return normalizeState(raw);
  }

  const api = {
    STORAGE_KEY_FALLBACK,
    createDefaultState,
    normalizeState,
    getEntriesForRound,
    addEntriesToRound,
    removeEntryFromRound,
    clearEntriesForRound,
    upsertHistoryRound,
    deleteHistoryRound,
    restoreRound1Seed,
    hasSimulationData,
    injectSimulationData,
    removeSimulationData,
    buildExportPayload,
    parseImportPayload,
  };

  global.GoldrichStore = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
