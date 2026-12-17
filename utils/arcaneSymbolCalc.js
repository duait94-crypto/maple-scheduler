// =========================================================================
// MapleStory 6 Arcane Symbols Equal Distribution Calculator Utility
// Formula: Lv.L -> Lv.(L+1) requires L^2 + 11 (Max Lv.20, Cumulative 2,679)
// =========================================================================
(function (global) {
  "use strict";

  const MIN_LEVEL = 1;
  const MAX_LEVEL = 20;

  const SYMBOLS = [
    { id: "yeoro", name: "여로", fullName: "소멸의 여로", reqLv: 200, accent: "#38bdf8", icon: "💠" },
    { id: "chewchew", name: "츄츄", fullName: "츄츄 아일랜드", reqLv: 210, accent: "#34d399", icon: "🌿" },
    { id: "lacheln", name: "레헬른", fullName: "레헬른", reqLv: 220, accent: "#c084fc", icon: "🎭" },
    { id: "arcana", name: "아르카나", fullName: "아르카나", reqLv: 225, accent: "#2dd4bf", icon: "✨" },
    { id: "morass", name: "모라스", fullName: "모라스", reqLv: 230, accent: "#fb7185", icon: "🩸" },
    { id: "esfera", name: "에스페라", fullName: "에스페라", reqLv: 235, accent: "#60a5fa", icon: "🌌" },
  ];

  // Precompute level-up requirements and cumulative table:
  // REQ_TABLE[L] = L^2 + 11 for L = 1..19, 0 for L = 20
  const REQ_TABLE = new Array(MAX_LEVEL + 1).fill(0);
  const CUM_TABLE = new Array(MAX_LEVEL + 1).fill(0);
  for (let lv = 1; lv < MAX_LEVEL; lv++) {
    REQ_TABLE[lv] = lv * lv + 11;
    CUM_TABLE[lv + 1] = CUM_TABLE[lv] + REQ_TABLE[lv];
  }
  const MAX_CUMULATIVE = CUM_TABLE[MAX_LEVEL]; // 2679

  function clampLevel(lv) {
    const n = Math.floor(Number(lv));
    if (!Number.isFinite(n)) return MIN_LEVEL;
    return Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, n));
  }

  function clampGrowth(growth, level) {
    const lv = clampLevel(level);
    if (lv >= MAX_LEVEL) return 0;
    const g = Math.floor(Number(growth));
    if (!Number.isFinite(g) || g < 0) return 0;
    return Math.min(MAX_CUMULATIVE - CUM_TABLE[lv], g);
  }

  function getLevelReq(level) {
    const lv = clampLevel(level);
    return lv >= MAX_LEVEL ? 0 : REQ_TABLE[lv];
  }

  function getCumAtLevel(level) {
    return CUM_TABLE[clampLevel(level)];
  }

  function toCumulative(level, growth) {
    const lv = clampLevel(level);
    if (lv >= MAX_LEVEL) return MAX_CUMULATIVE;
    const g = clampGrowth(growth, lv);
    return Math.min(MAX_CUMULATIVE, CUM_TABLE[lv] + g);
  }

  function fromCumulative(cum) {
    const clamped = Math.max(0, Math.min(MAX_CUMULATIVE, Math.floor(Number(cum) || 0)));
    if (clamped >= MAX_CUMULATIVE) {
      return {
        level: MAX_LEVEL,
        growth: 0,
        nextReq: 0,
        isMax: true,
        pct: 100,
        cum: MAX_CUMULATIVE,
      };
    }
    let lv = MIN_LEVEL;
    while (lv < MAX_LEVEL && CUM_TABLE[lv + 1] <= clamped) {
      lv++;
    }
    const growth = clamped - CUM_TABLE[lv];
    const nextReq = REQ_TABLE[lv];
    const pctVal = nextReq > 0 ? Math.min(100, Math.round((growth / nextReq) * 1000) / 10) : 100;
    return {
      level: lv,
      growth,
      nextReq,
      isMax: false,
      pct: pctVal,
      cum: clamped,
    };
  }

  function getSymbolArc(level) {
    const lv = clampLevel(level);
    return lv * 10 + 20;
  }

  function getStatMeta(statType) {
    if (statType === "xenon") {
      return { key: "xenon", label: "올스탯 (제논)", unit: "", perArc: 4.8 };
    }
    if (statType === "da") {
      return { key: "da", label: "최대 HP (데벤져)", unit: "", perArc: 210 };
    }
    return { key: "normal", label: "주스탯 (일반 직업)", unit: "", perArc: 10 };
  }

  function getSymbolStat(level, statType) {
    const arc = getSymbolArc(level);
    const meta = getStatMeta(statType);
    return Math.round(arc * meta.perArc);
  }

  /**
   * Parses single integers ("2560", "2,560") or multi-bundle sums ("20 + 20 + 20 + 2500", "20*3 + 2500").
   * Never uses eval().
   */
  function parseCouponExpression(rawInput) {
    const str = String(rawInput == null ? "" : rawInput).trim();
    if (!str) {
      return { total: 0, terms: [], isMultiTerm: false, valid: true, error: "" };
    }
    // Normalize full-width operators and spaces; strip thousand commas inside digits
    const normalized = str
      .replace(/,/g, "")
      .replace(/[＋]/g, "+")
      .replace(/[×✕xX＊]/g, "*");

    // Split on '+' or whitespace (only if not adjacent to '*')
    const plusParts = normalized
      .split(/\s*\+\s*/)
      .flatMap((part) => {
        const trimmed = part.trim();
        if (!trimmed) return [];
        // If user separated numbers with spaces (e.g. "20 20 2500") without '*', split on whitespace
        if (!trimmed.includes("*")) {
          return trimmed.split(/\s+/).filter(Boolean);
        }
        return [trimmed];
      });

    const terms = [];
    let total = 0;

    for (const token of plusParts) {
      if (/^\d+$/.test(token)) {
        const val = parseInt(token, 10);
        terms.push({ raw: token, value: val });
        total += val;
      } else if (/^\d+\s*\*\s*\d+$/.test(token)) {
        const [a, b] = token.split("*").map((s) => parseInt(s.trim(), 10));
        const val = a * b;
        terms.push({ raw: `${a}×${b}`, value: val });
        total += val;
      } else {
        return {
          total: 0,
          terms: [],
          isMultiTerm: false,
          valid: false,
          error: `인식할 수 없는 수식 항목: "${token}" (숫자와 + 또는 * 기호를 사용해주세요)`,
        };
      }
    }

    if (!Number.isSafeInteger(total) || total < 0) {
      return { total: 0, terms: [], isMultiTerm: false, valid: false, error: "수량이 너무 큽니다." };
    }

    return {
      total,
      terms,
      isMultiTerm: terms.length > 1 || (terms.length === 1 && terms[0].raw.includes("×")),
      valid: true,
      error: "",
    };
  }

  function createDefaultState() {
    return {
      mode: "bulk", // "bulk" | "individual"
      bulkLevel: 10,
      bulkGrowth: 0,
      symbols: SYMBOLS.map((s) => ({ id: s.id, level: 10, growth: 0 })),
      couponExpr: "2560",
      statType: "normal", // "normal" | "xenon" | "da"
    };
  }

  function normalizeState(raw) {
    const def = createDefaultState();
    if (!raw || typeof raw !== "object") return def;
    const mode = raw.mode === "individual" ? "individual" : "bulk";
    const bulkLevel = clampLevel(raw.bulkLevel != null ? raw.bulkLevel : def.bulkLevel);
    const bulkGrowth = clampGrowth(raw.bulkGrowth != null ? raw.bulkGrowth : def.bulkGrowth, bulkLevel);
    const statType = raw.statType === "xenon" || raw.statType === "da" ? raw.statType : "normal";
    const couponExpr = raw.couponExpr != null ? String(raw.couponExpr) : def.couponExpr;

    const rawMap = new Map();
    if (Array.isArray(raw.symbols)) {
      for (const item of raw.symbols) {
        if (item && item.id) rawMap.set(item.id, item);
      }
    }

    const symbols = SYMBOLS.map((meta) => {
      const saved = rawMap.get(meta.id);
      const lv = clampLevel(saved && saved.level != null ? saved.level : bulkLevel);
      const gr = clampGrowth(saved && saved.growth != null ? saved.growth : 0, lv);
      return { id: meta.id, level: lv, growth: gr };
    });

    return { mode, bulkLevel, bulkGrowth, symbols, couponExpr, statType };
  }

  /**
   * Core discrete water-filling equal distribution algorithm.
   * Raises the lowest symbols evenly so all 6 reach the highest uniform level/growth possible.
   * - remainderCoupons: 1..5 coupons left when coupons don't divide evenly across the tied lowest symbols.
   * - overflowCoupons: coupons left after all 6 symbols reach Lv.20 (MAX_CUMULATIVE = 2,679).
   */
  function calculateDistribution(rawState) {
    const st = normalizeState(rawState);
    const parsed = parseCouponExpression(st.couponExpr);
    const totalCoupons = parsed.valid ? parsed.total : 0;

    // 1. Build starting states
    const startStates = SYMBOLS.map((meta, idx) => {
      const lv = st.mode === "bulk" ? st.bulkLevel : st.symbols[idx].level;
      const gr = st.mode === "bulk" ? st.bulkGrowth : st.symbols[idx].growth;
      const cum = toCumulative(lv, gr);
      const normalized = fromCumulative(cum);
      return {
        meta,
        inputLevel: lv,
        inputGrowth: gr,
        start: {
          ...normalized,
          arc: getSymbolArc(normalized.level),
          stat: getSymbolStat(normalized.level, st.statType),
        },
        endCum: cum,
      };
    });

    const totalRemainingToMax = startStates.reduce((acc, s) => acc + (MAX_CUMULATIVE - s.endCum), 0);
    let remainderCoupons = 0;
    let overflowCoupons = 0;

    if (totalCoupons >= totalRemainingToMax) {
      // Every symbol reaches Lv.20 MAX
      for (const s of startStates) {
        s.endCum = MAX_CUMULATIVE;
      }
      overflowCoupons = totalCoupons - totalRemainingToMax;
      remainderCoupons = 0;
    } else if (totalCoupons > 0) {
      // Discrete water-filling among symbols not yet at MAX_CUMULATIVE
      let budget = totalCoupons;
      const activeIndices = startStates
        .map((s, idx) => idx)
        .filter((idx) => startStates[idx].endCum < MAX_CUMULATIVE);

      while (budget > 0 && activeIndices.length > 0) {
        // Find minimum current cumulative value among active symbols
        let minCum = MAX_CUMULATIVE;
        for (const idx of activeIndices) {
          if (startStates[idx].endCum < minCum) minCum = startStates[idx].endCum;
        }
        if (minCum >= MAX_CUMULATIVE) break;

        // Gather all symbols tied at minCum and find next higher ceiling
        const lowestGroup = [];
        let nextCeiling = MAX_CUMULATIVE;
        for (const idx of activeIndices) {
          const c = startStates[idx].endCum;
          if (c === minCum) {
            lowestGroup.push(idx);
          } else if (c < nextCeiling) {
            nextCeiling = c;
          }
        }

        const k = lowestGroup.length;
        const stepHeight = nextCeiling - minCum;
        const fullCost = k * stepHeight;

        if (budget >= fullCost) {
          for (const idx of lowestGroup) {
            startStates[idx].endCum = nextCeiling;
          }
          budget -= fullCost;
          // Remove any that reached MAX_CUMULATIVE
          for (let i = activeIndices.length - 1; i >= 0; i--) {
            if (startStates[activeIndices[i]].endCum >= MAX_CUMULATIVE) {
              activeIndices.splice(i, 1);
            }
          }
        } else {
          // Equally raise all k tied symbols by floor(budget / k); keep remainder separate
          const eachAdd = Math.floor(budget / k);
          const rem = budget % k;
          if (eachAdd > 0) {
            for (const idx of lowestGroup) {
              startStates[idx].endCum += eachAdd;
            }
          }
          remainderCoupons = rem;
          budget = 0;
          break;
        }
      }
    }

    // 2. Build final per-symbol summary
    const results = startStates.map((entry) => {
      const added = entry.endCum - entry.start.cum;
      const endNorm = fromCumulative(entry.endCum);
      const endArc = getSymbolArc(endNorm.level);
      const endStat = getSymbolStat(endNorm.level, st.statType);
      return {
        meta: entry.meta,
        start: entry.start,
        added,
        end: {
          ...endNorm,
          arc: endArc,
          stat: endStat,
        },
        levelDelta: endNorm.level - entry.start.level,
        arcDelta: endArc - entry.start.arc,
        statDelta: endStat - entry.start.stat,
        remainingToMaxAfter: MAX_CUMULATIVE - entry.endCum,
      };
    });

    const addedList = results.map((r) => r.added);
    const minAdded = Math.min(...addedList);
    const maxAdded = Math.max(...addedList);
    const isUniformAdded = minAdded === maxAdded;
    const usedCoupons = addedList.reduce((a, b) => a + b, 0);

    const totalStartArc = results.reduce((a, r) => a + r.start.arc, 0);
    const totalEndArc = results.reduce((a, r) => a + r.end.arc, 0);
    const totalStartStat = results.reduce((a, r) => a + r.start.stat, 0);
    const totalEndStat = results.reduce((a, r) => a + r.end.stat, 0);
    const maxedCountAfter = results.filter((r) => r.end.isMax).length;
    const totalRemainingToMaxAfter = results.reduce((a, r) => a + r.remainingToMaxAfter, 0);

    return {
      state: st,
      parsed,
      totalCoupons,
      usedCoupons,
      remainderCoupons,
      overflowCoupons,
      isUniformAdded,
      uniformAddedCount: isUniformAdded ? minAdded : null,
      minAdded,
      maxAdded,
      totalStartArc,
      totalEndArc,
      totalArcDelta: totalEndArc - totalStartArc,
      totalStartStat,
      totalEndStat,
      totalStatDelta: totalEndStat - totalStartStat,
      statMeta: getStatMeta(st.statType),
      maxedCountAfter,
      totalRemainingToMaxBefore: totalRemainingToMax,
      totalRemainingToMaxAfter,
      results,
    };
  }

  /**
   * Extracts 6 Arcane Symbols from a Nexon Open API character object (if available).
   */
  function extractFromNexonCharacter(charObj) {
    const rawList = charObj?.spec_data?.symbol?.symbol || [];
    const byId = new Map();
    for (const sym of rawList) {
      const name = String(sym.symbol_name || "");
      if (!name.includes("아케인")) continue;
      for (const meta of SYMBOLS) {
        if (name.includes(meta.name) || name.includes(meta.fullName)) {
          const lv = clampLevel(sym.symbol_level || 1);
          const gr = clampGrowth(sym.symbol_growth_count || 0, lv);
          byId.set(meta.id, { id: meta.id, level: lv, growth: gr });
          break;
        }
      }
    }
    if (byId.size === 0) return null;
    return SYMBOLS.map((meta) => byId.get(meta.id) || { id: meta.id, level: 1, growth: 0 });
  }

  const api = {
    MIN_LEVEL,
    MAX_LEVEL,
    MAX_CUMULATIVE,
    SYMBOLS,
    REQ_TABLE,
    CUM_TABLE,
    clampLevel,
    clampGrowth,
    getLevelReq,
    getCumAtLevel,
    toCumulative,
    fromCumulative,
    getSymbolArc,
    getStatMeta,
    getSymbolStat,
    parseCouponExpression,
    createDefaultState,
    normalizeState,
    calculateDistribution,
    extractFromNexonCharacter,
  };

  global.ArcaneSymbolCalc = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
