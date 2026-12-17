// =========================================================================
// MapleStory 'Goldrich Secret Vault' (골드리치의 비밀금고) Dashboard UI
// Depends on: window.GoldrichEngine, window.GoldrichStore
// =========================================================================
(function (global) {
  "use strict";

  // Ephemeral recommendation candidates per vault (kept in memory while navigating tabs)
  const _draftRecommendations = {
    gold: [],
    diamond: [],
  };
  let _activeRoot = null;
  let _activeCtx = null;

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatShortNum(n) {
    const v = Number(n) || 0;
    if (v >= 1000000) return `${(v / 10000).toFixed(0)}만`;
    if (v >= 10000) {
      const man = v / 10000;
      return `${Number.isInteger(man) ? man : man.toFixed(1)}만`;
    }
    return v.toLocaleString();
  }

  function copyToClipboard(text, showToast, label) {
    const val = String(text);
    const done = () => {
      if (typeof showToast === "function") {
        showToast(label ? `${label} 복사 완료 (${val})` : `복사 완료: ${val}`, "success");
      }
    };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(done).catch(() => fallbackCopy(val, done));
    } else {
      fallbackCopy(val, done);
    }
  }

  function fallbackCopy(val, cb) {
    try {
      const ta = document.createElement("textarea");
      ta.value = val;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      if (cb) cb();
    } catch (_) {}
  }

  // ---------- SVG Band Chart (Round Min~Max Winning Range + User Entries Overlay) ----------

  function renderBandChartSvg(model, entriesByRound, currentRoundInfo, currentEntries) {
    const rounds = model.rounds || [];
    const W = 760;
    const H = 260;
    const padL = 62;
    const padR = 24;
    const padT = 22;
    const padB = 38;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    // Build chart columns: historical rounds + "다음/현재 예측" Sweet Spot column
    const cols = rounds.map((r, i) => ({
      key: r.roundKey,
      label: r.roundLabel ? r.roundLabel.replace(/\s*\(시뮬\)/, "*") : `${i + 1}R`,
      min: Number(r.minWin),
      med: Number(r.medianWin) || Math.round((Number(r.minWin) + Number(r.maxWin)) / 2),
      max: Number(r.maxWin),
      entries:
        Array.isArray(entriesByRound?.[r.roundKey]) && entriesByRound[r.roundKey].length
          ? entriesByRound[r.roundKey]
          : Array.isArray(r.userEntries)
          ? r.userEntries
          : [],
      isForecast: false,
      isSim: Boolean(r.isSimulation),
    }));

    cols.push({
      key: currentRoundInfo.roundKey,
      label: "예측 구간",
      min: model.zones.core[0],
      med: model.estMedian,
      max: model.zones.core[1],
      entries: Array.isArray(currentEntries) ? currentEntries : [],
      isForecast: true,
      isSim: false,
    });

    // Compute Y domain covering all bands & user entries
    let yMin = Infinity;
    let yMax = 0;
    for (const c of cols) {
      if (c.min < yMin) yMin = c.min;
      if (c.max > yMax) yMax = c.max;
      for (const e of c.entries) {
        if (e < yMin) yMin = e;
        if (e > yMax) yMax = e;
      }
    }
    if (!Number.isFinite(yMin) || yMax <= 0) {
      yMin = 0;
      yMax = 100000;
    }
    const ySpan = Math.max(1000, yMax - yMin);
    const domainMin = Math.max(0, Math.floor((yMin - ySpan * 0.12) / 1000) * 1000);
    const domainMax = Math.ceil((yMax + ySpan * 0.14) / 1000) * 1000;
    const domainSpan = Math.max(1000, domainMax - domainMin);

    const xAt = (idx) => {
      if (cols.length === 1) return padL + plotW / 2;
      return padL + (plotW / (cols.length - 1)) * idx;
    };
    const yAt = (val) => padT + plotH - ((val - domainMin) / domainSpan) * plotH;

    // Grid lines (5 horizontal ticks)
    const gridLines = [];
    for (let t = 0; t <= 4; t++) {
      const val = Math.round(domainMin + (domainSpan * t) / 4);
      const y = yAt(val).toFixed(1);
      gridLines.push(`
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="${t === 0 ? "" : "3,4"}" />
        <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" fill="#94a3b8" font-size="10.5" font-weight="700">${esc(formatShortNum(val))}</text>
      `);
    }

    // Band polygon across historical rounds (if >= 2 historical rounds)
    let bandAreaSvg = "";
    const histCols = cols.filter((c) => !c.isForecast);
    if (histCols.length >= 2) {
      const topPts = histCols.map((c, idx) => `${xAt(idx).toFixed(1)},${yAt(c.max).toFixed(1)}`);
      const botPts = histCols
        .slice()
        .reverse()
        .map((c, rIdx) => {
          const origIdx = histCols.length - 1 - rIdx;
          return `${xAt(origIdx).toFixed(1)},${yAt(c.min).toFixed(1)}`;
        });
      const fillCol = model.vaultType === "diamond" ? "rgba(56,189,248,0.16)" : "rgba(251,191,36,0.16)";
      const strokeCol = model.vaultType === "diamond" ? "#38bdf8" : "#fbbf24";
      bandAreaSvg += `<polygon points="${topPts.concat(botPts).join(" ")}" fill="${fillCol}" />`;

      // Max cut line, Min line, Median line
      const maxPath = histCols.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(c.max).toFixed(1)}`).join(" ");
      const minPath = histCols.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(c.min).toFixed(1)}`).join(" ");
      const medPath = histCols.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(c.med).toFixed(1)}`).join(" ");
      bandAreaSvg += `
        <path d="${maxPath}" fill="none" stroke="${strokeCol}" stroke-width="1.6" stroke-opacity="0.7" />
        <path d="${minPath}" fill="none" stroke="${strokeCol}" stroke-width="1.6" stroke-opacity="0.7" />
        <path d="${medPath}" fill="none" stroke="#e2e8f0" stroke-width="2" stroke-dasharray="5,3" />
      `;

      // Dashed forecast bridge from last historical median to predicted median
      const lastIdx = histCols.length - 1;
      const forecastIdx = cols.length - 1;
      bandAreaSvg += `
        <line x1="${xAt(lastIdx).toFixed(1)}" y1="${yAt(histCols[lastIdx].med).toFixed(1)}"
              x2="${xAt(forecastIdx).toFixed(1)}" y2="${yAt(cols[forecastIdx].med).toFixed(1)}"
              stroke="#34d399" stroke-width="2" stroke-dasharray="4,4" />
      `;
    }

    // Per-column range bars, median dots, and user entry markers
    const colSvg = cols
      .map((c, idx) => {
        const cx = xAt(idx);
        const yTop = yAt(c.max);
        const yBot = yAt(c.min);
        const yMed = yAt(c.med);
        const barW = c.isForecast ? 28 : 16;
        const barH = Math.max(4, yBot - yTop);
        const barFill = c.isForecast
          ? "rgba(52,211,153,0.22)"
          : model.vaultType === "diamond"
          ? "rgba(56,189,248,0.26)"
          : "rgba(251,191,36,0.26)";
        const barStroke = c.isForecast
          ? "#34d399"
          : model.vaultType === "diamond"
          ? "#38bdf8"
          : "#fbbf24";

        const entryDots = c.entries
          .map((num, eIdx) => {
            const ey = yAt(num);
            // Slight horizontal jitter so stacked entries stay visible
            const jitter = ((eIdx % 5) - 2) * 3.5;
            const inBand = num >= c.min && num <= c.max;
            const isLow = num < c.min;
            const dotColor = inBand ? "#34d399" : isLow ? "#fb923c" : "#f43f5e";
            return `<circle cx="${(cx + jitter).toFixed(1)}" cy="${ey.toFixed(1)}" r="4.2" fill="${dotColor}" stroke="#0f172a" stroke-width="1.2">
              <title>${esc(c.label)} 내 응모: ${num.toLocaleString()} (${inBand ? "당첨 구간 내" : isLow ? "최소 컷 미만" : "최대 컷 초과"})</title>
            </circle>`;
          })
          .join("");

        return `
          <g>
            <rect x="${(cx - barW / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${barW}" height="${barH.toFixed(1)}"
                  rx="4" fill="${barFill}" stroke="${barStroke}" stroke-width="${c.isForecast ? "1.8" : "1.2"}"
                  stroke-dasharray="${c.isForecast ? "4,3" : ""}">
              <title>${esc(c.label)}: ${c.min.toLocaleString()} ~ ${c.max.toLocaleString()} (중앙 ${c.med.toLocaleString()})</title>
            </rect>
            <circle cx="${cx.toFixed(1)}" cy="${yMed.toFixed(1)}" r="3.2" fill="#f8fafc" />
            ${entryDots}
            <text x="${cx.toFixed(1)}" y="${H - 12}" text-anchor="middle" fill="${c.isForecast ? "#6ee7b7" : "#94a3b8"}" font-size="10.5" font-weight="${c.isForecast ? "800" : "700"}">${esc(c.label)}</text>
          </g>
        `;
      })
      .join("");

    return `
      <div class="gr-chart-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="gr-chart-svg" role="img" aria-label="라운드별 당첨 번호 범위 추이 차트">
          ${gridLines.join("")}
          ${bandAreaSvg}
          ${colSvg}
        </svg>
        <div class="gr-chart-legend">
          <span><i class="gr-leg-box" style="background:${model.vaultType === "diamond" ? "rgba(56,189,248,0.4)" : "rgba(251,191,36,0.4)"};border-color:${model.vaultType === "diamond" ? "#38bdf8" : "#fbbf24"};"></i>실측 당첨 범위 (최소~최대 컷)</span>
          <span><i class="gr-leg-box" style="background:rgba(52,211,153,0.3);border-color:#34d399;border-style:dashed;"></i>보정 예측 구간 (Sweet Spot)</span>
          <span><i class="gr-leg-dot" style="background:#34d399;"></i>내 응모 (당첨 밴드 내)</span>
          <span><i class="gr-leg-dot" style="background:#fb923c;"></i>내 응모 (최소 컷 미만)</span>
          <span><i class="gr-leg-dot" style="background:#f43f5e;"></i>내 응모 (최대 컷 초과)</span>
        </div>
      </div>
    `;
  }

  // ---------- Live 1-Second Countdown Tick ----------

  function tickTimers() {
    if (!_activeRoot || !global.GoldrichEngine) return;
    const goldEl = _activeRoot.querySelector("#grTimerGold");
    const diaEl = _activeRoot.querySelector("#grTimerDiamond");
    if (!goldEl && !diaEl) return;
    if (goldEl) {
      const gi = global.GoldrichEngine.getVaultRoundInfo("gold");
      goldEl.textContent = gi.remainingText;
    }
    if (diaEl) {
      const di = global.GoldrichEngine.getVaultRoundInfo("diamond");
      diaEl.textContent = di.remainingText;
    }
  }

  // ---------- Helper: Ensure Draft Recommendations Exist ----------

  function ensureDrafts(vaultType, model, st, currentEntries) {
    const Engine = global.GoldrichEngine;
    const remainSlots = Math.max(1, Engine.MAX_TICKETS - currentEntries.length);
    let list = _draftRecommendations[vaultType];
    if (!Array.isArray(list) || list.length === 0) {
      list = Engine.generatePortfolio(model, st.portfolio, remainSlots, currentEntries, st.antiBias);
      _draftRecommendations[vaultType] = list;
    } else {
      // Remove any draft numbers that were already submitted
      const submittedSet = new Set(currentEntries);
      _draftRecommendations[vaultType] = list.filter((item) => !submittedSet.has(item.num));
    }
    return _draftRecommendations[vaultType];
  }

  // ---------- Main View Mount ----------

  function mount(root, ctx) {
    const Engine = global.GoldrichEngine;
    const Store = global.GoldrichStore;
    if (!root || !Engine || !Store) return;

    _activeRoot = root;
    _activeCtx = ctx;

    const st = Store.normalizeState(ctx.getState());
    ctx.setState(st, false);

    const activeVault = st.activeVault;
    const spec = Engine.VAULT_SPECS[activeVault];
    const goldInfo = Engine.getVaultRoundInfo("gold");
    const diaInfo = Engine.getVaultRoundInfo("diamond");
    const activeInfo = activeVault === "diamond" ? diaInfo : goldInfo;

    const currentEntries = Store.getEntriesForRound(st, activeInfo.roundKey);
    const usedCount = currentEntries.length;
    const remainTickets = Math.max(0, Engine.MAX_TICKETS - usedCount);

    const model = Engine.buildRefinedModel(activeVault, st.historyRounds, st.entriesByRound);
    const drafts = ensureDrafts(activeVault, model, st, currentEntries);
    const selectedDraftCount = drafts.filter((d) => d.selected).length;

    const hasSim = Store.hasSimulationData(st);
    const piggyChecked = typeof ctx.getPiggyChecked === "function" ? Boolean(ctx.getPiggyChecked()) : st.piggyBankCheckedDate === goldInfo.dateLabel;

    // Portfolio ratio display normalized to 15 (and effective slots)
    const pSum = st.portfolio.aggressive + st.portfolio.core + st.portfolio.insurance || 15;
    const aggPct = Math.round((st.portfolio.aggressive / pSum) * 100);
    const corePct = Math.round((st.portfolio.core / pSum) * 100);
    const insPct = Math.max(0, 100 - aggPct - corePct);

    const vaultHistory = model.rounds.slice().reverse(); // newest first for table

    const priorDiff = model.estMedian - model.priorMedian;
    const priorDiffText =
      model.isRefined
        ? `${priorDiff >= 0 ? "+" : ""}${priorDiff.toLocaleString()} 보정됨`
        : "3R 이상 누적 시 자동 보정";

    root.innerHTML = `
      <div class="gr-shell">
        <!-- Hero Header & Vault Switcher -->
        <section class="gr-hero ${activeVault === "diamond" ? "is-diamond" : "is-gold"}">
          <div class="gr-hero-top">
            <div>
              <div class="gr-hero-title">
                <h2>🏦 골드리치의 비밀금고 최적 번호 추천 &amp; 자가 고도화 대시보드</h2>
                <span class="gr-stage-pill ${model.isRefined ? "refined" : "initial"}">${esc(model.stageLabel)}</span>
                <span class="winter-dday-pill">신뢰도 ${model.confidencePct}% · 누적 ${model.roundCount}R</span>
              </div>
              <p class="section-sub" style="margin-top:4px;">최소 유일 양수 게임 (1 ~ 9,999,999 · 중복 등록 불가 · 라운드당 최대 15회) · 인간 심리 회피 필터 + 3라운드 이상 누적 시 실측 당첨 컷 기반 Sweet Spot 자동 보정</p>
            </div>
            <div class="gr-hero-actions">
              <button type="button" class="btn-ghost btn-xs ${hasSim ? "gr-btn-sim-active" : ""}" id="btnGrToggleSim" title="5라운드 더미 데이터로 초기 단계 -> 자가 고도화 보정 변화를 즉시 테스트합니다">
                ${hasSim ? "🧪 시뮬레이션 데이터 제거" : "🧪 시뮬레이션 테스트 모드 (더미 5R)"}
              </button>
              <button type="button" class="btn-ghost btn-xs" id="btnGrExportJson">💾 금고 JSON 백업</button>
              <label class="btn-ghost btn-xs" style="cursor:pointer;display:inline-flex;align-items:center;">
                📂 불러오기
                <input type="file" id="fileGrImportJson" accept=".json,application/json" style="display:none;" />
              </label>
            </div>
          </div>

          <!-- Vault Switcher + Live Countdown + Daily Piggy Bank -->
          <div class="gr-vault-bar">
            <div class="gr-vault-tabs" role="tablist" aria-label="금고 선택">
              <button type="button" class="gr-vault-tab gold ${activeVault === "gold" ? "active" : ""}" data-gr-vault="gold">
                <div class="gr-vt-head">
                  <strong>🪙 황금 금고 (일간)</strong>
                  <span class="gr-vt-cut">1 ~ 1,000등 당첨</span>
                </div>
                <div class="gr-vt-meta">
                  <span>${esc(goldInfo.roundLabel)}</span>
                  <span class="gr-timer-chip">⏱ <b id="grTimerGold">${esc(goldInfo.remainingText)}</b></span>
                  <span>응모 ${Store.getEntriesForRound(st, goldInfo.roundKey).length}/15</span>
                </div>
              </button>

              <button type="button" class="gr-vault-tab diamond ${activeVault === "diamond" ? "active" : ""}" data-gr-vault="diamond">
                <div class="gr-vt-head">
                  <strong>💎 다이아 금고 (주간)</strong>
                  <span class="gr-vt-cut">1 ~ 23등 당첨</span>
                </div>
                <div class="gr-vt-meta">
                  <span>${esc(diaInfo.roundLabel)}</span>
                  <span class="gr-timer-chip">⏱ <b id="grTimerDiamond">${esc(diaInfo.remainingText)}</b></span>
                  <span>응모 ${Store.getEntriesForRound(st, diaInfo.roundKey).length}/15</span>
                </div>
              </button>
            </div>

            <div class="gr-status-card">
              <div class="gr-ticket-row">
                <div>
                  <div style="font-size:12px;color:var(--text-secondary);font-weight:700;">${esc(activeInfo.roundLabel)} (${esc(activeInfo.periodLabel)})</div>
                  <div style="font-size:17px;font-weight:800;margin-top:2px;">
                    남은 티켓 <span style="color:${remainTickets > 0 ? "#fde68a" : "#6ee7b7"};">${remainTickets}장</span>
                    <small style="font-size:12px;color:var(--text-muted);font-weight:600;">(${usedCount} / 15회 사용)</small>
                  </div>
                </div>
                <label class="gr-piggy-check ${piggyChecked ? "is-done" : ""}">
                  <input type="checkbox" id="chkGrPiggyBank" ${piggyChecked ? "checked" : ""} />
                  <span>🐷 일일 첫 응모 보상<br/><small>저금통 부스터(170배) 체크</small></span>
                </label>
              </div>
              <div class="arc-prog-track" style="height:7px;">
                <div class="arc-prog-fill" style="width:${Math.round((usedCount / 15) * 100)}%;"></div>
              </div>
            </div>
          </div>
        </section>

        <!-- Self-Refining Model KPI & Zone Summary -->
        <section class="gr-model-panel">
          <div class="gr-zone-grid">
            <div class="gr-zone-card tier-agg">
              <div class="gr-zone-head">
                <span class="gr-tier-dot agg"></span>
                <strong>저구간 공격형</strong>
                <span class="gr-zone-cnt">${st.portfolio.aggressive}장 (${aggPct}%)</span>
              </div>
              <div class="gr-zone-range" id="grZoneAgg">${model.zones.aggressive[0].toLocaleString()} ~ ${model.zones.aggressive[1].toLocaleString()}</div>
              <div class="section-sub">중복 리스크 감수 · 최상위권 노림수</div>
            </div>

            <div class="gr-zone-card tier-core">
              <div class="gr-zone-head">
                <span class="gr-tier-dot core"></span>
                <strong>핵심 밀집 예측 (Sweet Spot)</strong>
                <span class="gr-zone-cnt">${st.portfolio.core}장 (${corePct}%)</span>
              </div>
              <div class="gr-zone-range" id="grZoneCore">${model.zones.core[0].toLocaleString()} ~ ${model.zones.core[1].toLocaleString()}</div>
              <div class="section-sub">예상 중앙값 <strong>${model.estMedian.toLocaleString()}</strong> · 초기 대비 ${esc(priorDiffText)}</div>
            </div>

            <div class="gr-zone-card tier-ins">
              <div class="gr-zone-head">
                <span class="gr-tier-dot ins"></span>
                <strong>고구간 보험형</strong>
                <span class="gr-zone-cnt">${st.portfolio.insurance}장 (${insPct}%)</span>
              </div>
              <div class="gr-zone-range" id="grZoneIns">${model.zones.insurance[0].toLocaleString()} ~ ${model.zones.insurance[1].toLocaleString()}</div>
              <div class="section-sub">컷 급등 대비 안전마진 확보 구간</div>
            </div>
          </div>

          <div class="gr-feedback-banner status-${esc(model.feedback.status)}" id="grFeedbackBanner">
            <span class="gr-fb-icon">${model.feedback.status === "low" ? "📈" : model.feedback.status === "high" ? "📉" : model.feedback.status === "good" ? "🎯" : "🧠"}</span>
            <div style="flex:1;min-width:220px;">
              <div class="gr-fb-head">${esc(model.feedback.headline)}</div>
              <div class="gr-fb-detail">${esc(model.feedback.detail)}</div>
              <div class="gr-fb-sub">${esc(model.calibrationNote)}</div>
            </div>
            <div class="gr-conf-box">
              <div style="font-size:11px;color:var(--text-muted);font-weight:700;">모델 신뢰도</div>
              <div class="gr-conf-val">${model.confidencePct}%</div>
              <div style="font-size:10.5px;color:var(--text-secondary);">누적 ${model.roundCount}R / 고도화 3R+</div>
            </div>
          </div>
        </section>

        <!-- Section A & B: Recommendation Engine + My Submitted Numbers -->
        <div class="gr-main-split">
          <!-- Left: Optimal Number Recommendation Engine -->
          <section class="winter-section-panel">
            <div class="winter-panel-head">
              <h3>🎲 A. 최적 번호 추천 엔진 (포트폴리오 분배)</h3>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn-primary btn-xs" id="btnGrGenerate">🎲 번호 새로 추천 (${remainTickets > 0 ? `${remainTickets}장` : "15장"})</button>
              </div>
            </div>
            <div class="winter-panel-body">
              <!-- Portfolio Ratio Sliders -->
              <div class="gr-control-box">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
                  <strong style="font-size:13px;">⚖️ 위험 분산 비율 (합계 15장 기준)</strong>
                  <div class="winter-btn-group">
                    <button type="button" class="winter-step-btn muted" data-gr-preset="3,9,3">밸런스 3:9:3</button>
                    <button type="button" class="winter-step-btn muted" data-gr-preset="1,10,4">안정형 1:10:4</button>
                    <button type="button" class="winter-step-btn muted" data-gr-preset="5,8,2">공격형 5:8:2</button>
                  </div>
                </div>

                <div class="gr-ratio-bar">
                  <div style="width:${aggPct}%;background:#fb923c;" title="저구간 공격형 ${aggPct}%"></div>
                  <div style="width:${corePct}%;background:#34d399;" title="핵심 밀집 예측 ${corePct}%"></div>
                  <div style="width:${insPct}%;background:#38bdf8;" title="고구간 보험형 ${insPct}%"></div>
                </div>

                <div class="gr-sliders-grid">
                  <label class="gr-slider-item">
                    <span><i class="gr-tier-dot agg"></i> 저구간 공격형 <b id="grLblAgg">${st.portfolio.aggressive}</b>장</span>
                    <input type="range" min="0" max="15" value="${st.portfolio.aggressive}" id="slGrAgg" />
                  </label>
                  <label class="gr-slider-item">
                    <span><i class="gr-tier-dot core"></i> 핵심 밀집 <b id="grLblCore">${st.portfolio.core}</b>장</span>
                    <input type="range" min="0" max="15" value="${st.portfolio.core}" id="slGrCore" />
                  </label>
                  <label class="gr-slider-item">
                    <span><i class="gr-tier-dot ins"></i> 고구간 보험형 <b id="grLblIns">${st.portfolio.insurance}</b>장</span>
                    <input type="range" min="0" max="15" value="${st.portfolio.insurance}" id="slGrIns" />
                  </label>
                </div>

                <!-- Anti-Bias Filter Checkboxes -->
                <div class="gr-antibias-row">
                  <span style="font-size:11.5px;font-weight:800;color:#bae6fd;">🛡️ 심리 회피 필터:</span>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidRoundEnd" ${st.antiBias.avoidRoundEnd ? "checked" : ""} />끝자리 0·5 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidDate" ${st.antiBias.avoidDate ? "checked" : ""} />생일·연도(1990~2026) 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidRepeat" ${st.antiBias.avoidRepeat ? "checked" : ""} />반복·대칭(7777) 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidSequential" ${st.antiBias.avoidSequential ? "checked" : ""} />연속수(1234) 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidMeme" ${st.antiBias.avoidMeme ? "checked" : ""} />밈·인기수 제외</label>
                </div>
              </div>

              <!-- Recommended Numbers Grid -->
              <div class="gr-rec-actions">
                <span class="section-sub">추천 카드 클릭으로 선택/해제 · ↻ 개별 재생성 · 📋 인게임 복사</span>
                <div class="winter-btn-group">
                  <button type="button" class="winter-step-btn muted" id="btnGrSelectAll">전체 선택/해제</button>
                  <button type="button" class="winter-step-btn muted" id="btnGrCopySelected">📋 선택 복사</button>
                  <button type="button" class="btn-primary btn-xs" id="btnGrSaveSelected" ${selectedDraftCount === 0 || remainTickets === 0 ? "disabled" : ""}>
                    ✓ 선택 번호 응모 저장 (${Math.min(selectedDraftCount, remainTickets)}개)
                  </button>
                </div>
              </div>

              <div class="gr-rec-grid" id="grRecGrid">
                ${
                  drafts.length === 0
                    ? `<div class="section-sub" style="padding:18px;text-align:center;">추천 번호가 비어 있습니다. 상단 '번호 새로 추천' 버튼을 눌러주세요.</div>`
                    : drafts
                        .map(
                          (item, idx) => `
                        <div class="gr-rec-card tier-${esc(item.tier)} ${item.selected ? "is-selected" : ""}" data-gr-rec-idx="${idx}">
                          <div class="gr-rec-top">
                            <span class="gr-rec-tier"><i class="gr-tier-dot ${item.tier === "aggressive" ? "agg" : item.tier === "insurance" ? "ins" : "core"}"></i>${esc(item.tierLabel)}</span>
                            <span class="gr-rec-chk">${item.selected ? "✓" : ""}</span>
                          </div>
                          <div class="gr-rec-num">${item.num.toLocaleString()}</div>
                          <div class="gr-rec-foot">
                            <span class="gr-ab-badge ${item.antiBias?.passed ? "pass" : "warn"}">${item.antiBias?.passed ? "✓ 회피통과" : esc((item.antiBias?.reasons || [])[0] || "주의")}</span>
                            <div class="gr-rec-mini-btns">
                              <button type="button" class="gr-icon-btn" data-gr-copy-num="${item.num}" title="숫자만 복사 (인게임 붙여넣기용)">📋</button>
                              <button type="button" class="gr-icon-btn" data-gr-reroll="${idx}" title="이 슬롯만 다시 추천">↻</button>
                            </div>
                          </div>
                        </div>`
                        )
                        .join("")
                }
              </div>
            </div>
          </section>

          <!-- Right: My Submitted Entries (Current Round) -->
          <section class="winter-section-panel">
            <div class="winter-panel-head">
              <h3>📝 내 응모 번호 (${esc(activeInfo.roundLabel)})</h3>
              <span class="panel-count">${usedCount} / 15회</span>
            </div>
            <div class="winter-panel-body">
              <div class="gr-manual-row">
                <input type="text" id="grManualInput" class="arc-input" placeholder="직접 입력 (예: 34817 또는 24183, 41927)" autocomplete="off" />
                <button type="button" class="btn-primary btn-xs" id="btnGrAddManual" ${remainTickets === 0 ? "disabled" : ""}>+ 등록</button>
              </div>
              <div class="section-sub" id="grManualHint">1 ~ 9,999,999 범위 · 이미 등록한 번호 자동 중복 방지 · 클릭 시 숫자 복사</div>

              <div class="gr-entries-list" id="grEntriesList">
                ${
                  currentEntries.length === 0
                    ? `<div class="gr-empty-box">아직 ${esc(activeInfo.roundLabel)}에 저장된 응모 번호가 없습니다.<br/>좌측 추천 번호를 선택해 <strong>응모 저장</strong>하거나 위에서 직접 입력하세요.</div>`
                    : currentEntries
                        .map((num, i) => {
                          const ab = Engine.evaluateAntiBias(num, st.antiBias);
                          const inCore = num >= model.zones.core[0] && num <= model.zones.core[1];
                          const isLow = num < model.zones.core[0];
                          const tierCls = inCore ? "core" : isLow ? "agg" : "ins";
                          return `
                            <div class="gr-entry-row">
                              <span class="gr-entry-idx">#${i + 1}</span>
                              <i class="gr-tier-dot ${tierCls}" title="${inCore ? "핵심 예측 구간" : isLow ? "저구간" : "고구간"}"></i>
                              <button type="button" class="gr-entry-num-btn" data-gr-copy-num="${num}" title="클릭해서 숫자 복사">${num.toLocaleString()}</button>
                              ${
                                !ab.passed
                                  ? `<span class="gr-ab-badge warn" title="심리 회피 경고: ${esc(ab.reasons.join(", "))}">⚠ ${esc(ab.reasons[0])}</span>`
                                  : `<span class="gr-ab-badge pass">✓ 안전</span>`
                              }
                              <button type="button" class="gr-icon-btn danger" data-gr-del-entry="${num}" title="삭제">✕</button>
                            </div>`;
                        })
                        .join("")
                }
              </div>

              ${
                currentEntries.length > 0
                  ? `
                    <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:8px;border-top:1px solid var(--border-subtle);">
                      <button type="button" class="btn-ghost btn-xs" id="btnGrCopyAllEntries">📋 내 응모 번호 전체 복사</button>
                      <button type="button" class="btn-ghost btn-xs" id="btnGrClearRound" style="color:var(--accent-rose);">현재 라운드 비우기</button>
                    </div>`
                  : ""
              }
            </div>
          </section>
        </div>

        <!-- Section C: Visualization Band Chart + Round Winning Data Collection -->
        <section class="winter-section-panel">
          <div class="winter-panel-head">
            <h3>📊 B. 라운드별 당첨 범위 추이 &amp; 자가 고도화 데이터 수집</h3>
            <span class="world-chip">${esc(spec.name)} 누적 ${model.roundCount}라운드</span>
          </div>
          <div class="winter-panel-body">
            ${renderBandChartSvg(model, st.entriesByRound, activeInfo, currentEntries)}

            <!-- Winning Data Registration Form -->
            <div class="gr-collect-grid">
              <div class="gr-collect-card">
                <h4 style="font-size:13.5px;font-weight:800;margin-bottom:6px;">📥 종료 라운드 실제 당첨 데이터 등록</h4>
                <div class="gr-form-grid">
                  <label class="arc-field">
                    <span class="arc-field-label">라운드 라벨</span>
                    <input type="text" id="grHistLabel" class="arc-input" value="${esc(activeInfo.roundLabel)}" placeholder="예: 황금 1라운드" />
                  </label>
                  <label class="arc-field">
                    <span class="arc-field-label">라운드 날짜 (YYYY-MM-DD)</span>
                    <input type="text" id="grHistDate" class="arc-input" value="${esc(activeInfo.dateLabel)}" placeholder="2026-12-17" />
                  </label>
                </div>
                <div class="gr-form-grid-3" style="margin-top:8px;">
                  <label class="arc-field">
                    <span class="arc-field-label">최소 당첨 번호 *</span>
                    <input type="number" id="grHistMin" class="arc-input" min="1" max="9999999" placeholder="예: 28513" />
                  </label>
                  <label class="arc-field">
                    <span class="arc-field-label">중앙값 (비우면 자동)</span>
                    <input type="number" id="grHistMed" class="arc-input" min="1" max="9999999" placeholder="자동 계산" />
                  </label>
                  <label class="arc-field">
                    <span class="arc-field-label">최대 당첨 컷 *</span>
                    <input type="number" id="grHistMax" class="arc-input" min="1" max="9999999" placeholder="예: 76419" />
                  </label>
                </div>
                <div style="margin-top:8px;">
                  <label class="arc-field">
                    <span class="arc-field-label">또는 당첨 번호 목록 붙여넣기 (쉼표·줄바꿈·공백 구분 자동 파싱)</span>
                    <textarea id="grHistPaste" class="gr-textarea" rows="2" placeholder="예: 24317, 29481, 34912, 44812, 57921, 67429 (붙여넣으면 최소/중앙/최대 자동 입력)"></textarea>
                  </label>
                  <div class="section-sub" id="grPastePreview" style="margin-top:4px;">당첨 번호 목록을 붙여넣으면 분포(최소·중앙·최대 컷)가 자동 추출됩니다.</div>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;flex-wrap:wrap;">
                  <input type="text" id="grHistMemo" class="arc-input" style="flex:1;min-width:160px;font-size:12.5px;padding:7px 10px;" placeholder="메모 (선택, 예: 주말 참여자 급증)" />
                  <button type="button" class="btn-primary btn-xs" id="btnGrSaveHistory">+ 당첨 데이터 저장 &amp; 모델 보정</button>
                </div>
              </div>

              <!-- Saved Historical Rounds Table -->
              <div class="gr-collect-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                  <h4 style="font-size:13.5px;font-weight:800;">📚 수집된 ${esc(spec.name)} 당첨 이력 (${vaultHistory.length}건)</h4>
                  <span class="section-sub">3건 이상 누적 시 자가 고도화 자동 활성</span>
                </div>
                ${
                  vaultHistory.length === 0
                    ? `<div class="gr-empty-box">수집된 ${esc(spec.name)} 라운드 이력이 아직 없습니다.<br/>좌측 폼에 종료된 라운드 당첨 구간을 입력하거나, 상단 <strong>🧪 시뮬레이션 테스트 모드</strong>로 5라운드 보정 효과를 바로 확인해보세요.</div>`
                    : `
                      <div class="gr-hist-list">
                        ${vaultHistory
                          .map((r) => {
                            const rEntries =
                              Array.isArray(st.entriesByRound?.[r.roundKey]) && st.entriesByRound[r.roundKey].length
                                ? st.entriesByRound[r.roundKey]
                                : r.userEntries || [];
                            const hits = rEntries.filter((n) => n >= r.minWin && n <= r.maxWin).length;
                            return `
                              <div class="gr-hist-item">
                                <div class="gr-hist-main">
                                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                                    <strong>${esc(r.roundLabel)}</strong>
                                    <span class="world-chip">${esc(r.dateLabel || r.roundKey)}</span>
                                    ${r.isSimulation ? `<span class="winter-scope-tag challenger">시뮬레이션</span>` : ""}
                                    ${rEntries.length ? `<span class="gr-ab-badge ${hits > 0 ? "pass" : "warn"}">내 응모 ${hits}/${rEntries.length} 구간내</span>` : ""}
                                  </div>
                                  <div class="gr-hist-nums">
                                    최소 <b>${r.minWin.toLocaleString()}</b> · 중앙 <b>${r.medianWin.toLocaleString()}</b> · 최대 컷 <b>${r.maxWin.toLocaleString()}</b>
                                    ${r.rawNumbers?.length ? `<small>(목록 ${r.rawNumbers.length}개)</small>` : ""}
                                  </div>
                                  ${r.memo ? `<div class="section-sub">${esc(r.memo)}</div>` : ""}
                                </div>
                                <button type="button" class="gr-icon-btn danger" data-gr-del-hist="${esc(r.id)}" title="이력 삭제">✕</button>
                              </div>`;
                          })
                          .join("")}
                      </div>`
                }
              </div>
            </div>
          </div>
        </section>
      </div>
    `;

    const rerenderPreserveScroll = (regenDrafts = false) => {
      const prevScroll = root.scrollTop;
      if (regenDrafts) _draftRecommendations[st.activeVault] = [];
      ctx.setState(st, true);
      mount(root, ctx);
      root.scrollTop = prevScroll;
    };

    // ----- Bind Events -----

    // Vault switch (Gold <-> Diamond)
    root.querySelectorAll("[data-gr-vault]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextV = btn.dataset.grVault === "diamond" ? "diamond" : "gold";
        if (st.activeVault === nextV) return;
        st.activeVault = nextV;
        rerenderPreserveScroll(false);
      });
    });

    // Daily piggy-bank reward checkbox (2-way synced with Winter tab!)
    root.querySelector("#chkGrPiggyBank")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      st.piggyBankCheckedDate = checked ? goldInfo.dateLabel : "";
      if (typeof ctx.setPiggyChecked === "function") {
        ctx.setPiggyChecked(checked);
      }
      ctx.setState(st, true);
      e.target.closest(".gr-piggy-check")?.classList.toggle("is-done", checked);
      if (typeof ctx.showToast === "function") {
        ctx.showToast(checked ? "일일 첫 응모 저금통 부스터 수령을 체크했습니다." : "저금통 부스터 체크를 해제했습니다.", "info");
      }
    });

    // Simulation Test Mode Toggle
    root.querySelector("#btnGrToggleSim")?.addEventListener("click", () => {
      if (Store.hasSimulationData(st)) {
        const removed = Store.removeSimulationData(st);
        _draftRecommendations.gold = [];
        _draftRecommendations.diamond = [];
        rerenderPreserveScroll(true);
        ctx.showToast?.(`시뮬레이션 더미 데이터 ${removed}라운드를 제거하고 초기 상태로 복원했습니다.`, "info");
      } else {
        const added = Store.injectSimulationData(st);
        _draftRecommendations.gold = [];
        _draftRecommendations.diamond = [];
        rerenderPreserveScroll(true);
        ctx.showToast?.(`시뮬레이션 더미 데이터 ${added}라운드를 주입했습니다! 3R+ 자가 고도화 보정 결과를 확인하세요.`, "success");
      }
    });

    // Goldrich Dedicated JSON Export / Import
    root.querySelector("#btnGrExportJson")?.addEventListener("click", () => {
      try {
        const payload = Store.buildExportPayload(st);
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `GoldrichVault_Backup_${goldInfo.dateLabel}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        ctx.showToast?.("골드리치의 비밀금고 데이터 JSON 백업을 저장했습니다.", "success");
      } catch (err) {
        ctx.showToast?.("백업 내보내기 실패: " + err.message, "error");
      }
    });

    root.querySelector("#fileGrImportJson")?.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      e.target.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const imported = Store.parseImportPayload(text);
        _draftRecommendations.gold = [];
        _draftRecommendations.diamond = [];
        ctx.setState(imported, true);
        mount(root, ctx);
        ctx.showToast?.(`골드리치 백업 복원 완료 (당첨 이력 ${imported.historyRounds.length}건)`, "success");
      } catch (err) {
        ctx.showToast?.("JSON 불러오기 실패: " + err.message, "error");
      }
    });

    // Portfolio Ratio Sliders (auto-balance sum to 15 so UX feels effortless)
    const slAgg = root.querySelector("#slGrAgg");
    const slCore = root.querySelector("#slGrCore");
    const slIns = root.querySelector("#slGrIns");

    const applySliderChange = (changedKey, newVal) => {
      const v = Math.max(0, Math.min(15, Math.floor(Number(newVal) || 0)));
      const next = { ...st.portfolio, [changedKey]: v };
      // Rebalance the other two keys to keep sum === 15
      const others = ["core", "insurance", "aggressive"].filter((k) => k !== changedKey);
      let rem = 15 - v;
      const otherSum = next[others[0]] + next[others[1]];
      if (otherSum === 0) {
        next[others[0]] = rem;
        next[others[1]] = 0;
      } else {
        const first = Math.min(rem, Math.round((next[others[0]] / otherSum) * rem));
        next[others[0]] = first;
        next[others[1]] = Math.max(0, rem - first);
      }
      st.portfolio = next;
      rerenderPreserveScroll(true);
    };

    slAgg?.addEventListener("change", (e) => applySliderChange("aggressive", e.target.value));
    slCore?.addEventListener("change", (e) => applySliderChange("core", e.target.value));
    slIns?.addEventListener("change", (e) => applySliderChange("insurance", e.target.value));

    // Ratio Presets
    root.querySelectorAll("[data-gr-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const [a, c, i] = String(btn.dataset.grPreset || "3,9,3").split(",").map(Number);
        st.portfolio = { aggressive: a, core: c, insurance: i };
        rerenderPreserveScroll(true);
      });
    });

    // Anti-Bias checkboxes
    root.querySelectorAll("[data-gr-ab]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const key = chk.dataset.grAb;
        if (!key) return;
        st.antiBias[key] = chk.checked;
        rerenderPreserveScroll(true);
      });
    });

    // Generate new recommendation batch
    root.querySelector("#btnGrGenerate")?.addEventListener("click", () => {
      const slots = remainTickets > 0 ? remainTickets : Engine.MAX_TICKETS;
      _draftRecommendations[activeVault] = Engine.generatePortfolio(
        model,
        st.portfolio,
        slots,
        currentEntries,
        st.antiBias
      );
      rerenderPreserveScroll(false);
    });

    // Click recommendation card to toggle selection
    root.querySelectorAll("[data-gr-rec-idx]").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("button")) return;
        const idx = Number(card.dataset.grRecIdx);
        const list = _draftRecommendations[activeVault] || [];
        if (!list[idx]) return;
        list[idx].selected = !list[idx].selected;
        rerenderPreserveScroll(false);
      });
    });

    // Individual reroll button
    root.querySelectorAll("[data-gr-reroll]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const idx = Number(btn.dataset.grReroll);
        const list = _draftRecommendations[activeVault] || [];
        if (!list[idx]) return;
        const exclude = [
          ...currentEntries,
          ...list.map((x) => x.num),
        ];
        const fresh = Engine.rerollSinglePick(model, list[idx].tier, exclude, st.antiBias);
        if (fresh) {
          list[idx] = fresh;
          list.sort((a, b) => a.num - b.num);
        }
        rerenderPreserveScroll(false);
      });
    });

    // Copy single number button (both recommendations and saved entries)
    root.querySelectorAll("[data-gr-copy-num]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        copyToClipboard(btn.dataset.grCopyNum, ctx.showToast, "응모 번호");
      });
    });

    // Select all / deselect all recommendations
    root.querySelector("#btnGrSelectAll")?.addEventListener("click", () => {
      const list = _draftRecommendations[activeVault] || [];
      const allSel = list.length > 0 && list.every((x) => x.selected);
      for (const item of list) item.selected = !allSel;
      rerenderPreserveScroll(false);
    });

    // Copy selected recommendation numbers
    root.querySelector("#btnGrCopySelected")?.addEventListener("click", () => {
      const nums = (_draftRecommendations[activeVault] || []).filter((x) => x.selected).map((x) => x.num);
      if (!nums.length) {
        ctx.showToast?.("선택된 추천 번호가 없습니다.", "warn");
        return;
      }
      copyToClipboard(nums.join(", "), ctx.showToast, `선택 번호 ${nums.length}개`);
    });

    // Save selected recommendation numbers into My Entries
    root.querySelector("#btnGrSaveSelected")?.addEventListener("click", () => {
      const list = _draftRecommendations[activeVault] || [];
      const chosen = list.filter((x) => x.selected).map((x) => x.num);
      if (!chosen.length) return;
      const res = Store.addEntriesToRound(st, activeInfo.roundKey, chosen);
      // Auto-check daily piggy bank when first entry is saved!
      if (res.added.length > 0 && !piggyChecked) {
        st.piggyBankCheckedDate = goldInfo.dateLabel;
        ctx.setPiggyChecked?.(true);
      }
      const addedSet = new Set(res.added);
      _draftRecommendations[activeVault] = list.filter((x) => !addedSet.has(x.num));
      rerenderPreserveScroll(false);
      const msgs = [`${res.added.length}개 응모 번호 저장 완료`];
      if (res.duplicates.length) msgs.push(`중복 ${res.duplicates.length}개 제외`);
      if (res.rejectedCapacity.length) msgs.push(`15회 한도 초과 ${res.rejectedCapacity.length}개 제외`);
      ctx.showToast?.(msgs.join(" · "), "success");
    });

    // Manual entry addition
    const addManualFn = () => {
      const inp = root.querySelector("#grManualInput");
      if (!inp) return;
      const raw = inp.value.trim();
      if (!raw) return;
      const cleaned = raw.replace(/(\d),(?=\d{3}\b)/g, "$1");
      const nums = (cleaned.match(/\d+/g) || []).map((x) => parseInt(x, 10));
      if (!nums.length) {
        ctx.showToast?.("1 ~ 9,999,999 사이의 숫자를 입력해주세요.", "error");
        return;
      }
      const res = Store.addEntriesToRound(st, activeInfo.roundKey, nums);
      if (res.added.length > 0 && !piggyChecked) {
        st.piggyBankCheckedDate = goldInfo.dateLabel;
        ctx.setPiggyChecked?.(true);
      }
      inp.value = "";
      rerenderPreserveScroll(false);
      if (res.added.length > 0) {
        const extra = [];
        if (res.duplicates.length) extra.push(`중복 ${res.duplicates.length}개 제외`);
        if (res.rejectedCapacity.length) extra.push(`15회 초과 ${res.rejectedCapacity.length}개 제외`);
        ctx.showToast?.(`${res.added.length}개 등록 완료${extra.length ? ` (${extra.join(", ")})` : ""}`, "success");
      } else if (res.duplicates.length) {
        ctx.showToast?.("이미 등록된 번호는 재등록할 수 없습니다.", "warn");
      } else if (res.rejectedCapacity.length) {
        ctx.showToast?.("라운드당 최대 15회까지만 등록할 수 있습니다.", "warn");
      } else {
        ctx.showToast?.("1 ~ 9,999,999 범위의 유효한 숫자를 입력해주세요.", "error");
      }
    };
    root.querySelector("#btnGrAddManual")?.addEventListener("click", addManualFn);
    root.querySelector("#grManualInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        addManualFn();
      }
    });

    // Delete single entry
    root.querySelectorAll("[data-gr-del-entry]").forEach((btn) => {
      btn.addEventListener("click", () => {
        Store.removeEntryFromRound(st, activeInfo.roundKey, Number(btn.dataset.grDelEntry));
        rerenderPreserveScroll(false);
      });
    });

    // Copy all entries
    root.querySelector("#btnGrCopyAllEntries")?.addEventListener("click", () => {
      copyToClipboard(currentEntries.join(", "), ctx.showToast, `응모 번호 ${currentEntries.length}개`);
    });

    // Clear current round entries
    root.querySelector("#btnGrClearRound")?.addEventListener("click", () => {
      if (!confirm(`${activeInfo.roundLabel}에 저장된 내 응모 번호 ${currentEntries.length}개를 모두 비울까요?`)) return;
      Store.clearEntriesForRound(st, activeInfo.roundKey);
      rerenderPreserveScroll(true);
      ctx.showToast?.("현재 라운드 응모 번호를 비웠습니다.", "info");
    });

    // Winning number list paste live auto-parser
    const pasteArea = root.querySelector("#grHistPaste");
    const minInp = root.querySelector("#grHistMin");
    const medInp = root.querySelector("#grHistMed");
    const maxInp = root.querySelector("#grHistMax");
    const pastePreview = root.querySelector("#grPastePreview");
    let lastParsedRawNums = [];

    pasteArea?.addEventListener("input", () => {
      const parsed = Engine.parseWinningNumbersText(pasteArea.value);
      if (!pasteArea.value.trim()) {
        lastParsedRawNums = [];
        if (pastePreview) pastePreview.textContent = "당첨 번호 목록을 붙여넣으면 분포(최소·중앙·최대 컷)가 자동 추출됩니다.";
        return;
      }
      if (!parsed.valid) {
        lastParsedRawNums = [];
        if (pastePreview) pastePreview.innerHTML = `<span style="color:#fda4af;">⚠️ ${esc(parsed.error)}</span>`;
        return;
      }
      lastParsedRawNums = parsed.numbers;
      if (minInp) minInp.value = String(parsed.min);
      if (medInp) medInp.value = String(parsed.median);
      if (maxInp) maxInp.value = String(parsed.max);
      if (pastePreview) {
        pastePreview.innerHTML = `<span style="color:#6ee7b7;">✓ ${parsed.count.toLocaleString()}개 당첨 번호 인식 완료 — 최소 <strong>${parsed.min.toLocaleString()}</strong> / 중앙 <strong>${parsed.median.toLocaleString()}</strong> / 최대 컷 <strong>${parsed.max.toLocaleString()}</strong></span>`;
      }
    });

    // Save winning round history & trigger self-refining recalculation
    root.querySelector("#btnGrSaveHistory")?.addEventListener("click", () => {
      const labelVal = root.querySelector("#grHistLabel")?.value?.trim() || activeInfo.roundLabel;
      const dateVal = root.querySelector("#grHistDate")?.value?.trim() || activeInfo.dateLabel;
      const minVal = Number(minInp?.value);
      const medVal = Number(medInp?.value) || 0;
      const maxVal = Number(maxInp?.value);
      const memoVal = root.querySelector("#grHistMemo")?.value?.trim() || "";

      const res = Store.upsertHistoryRound(st, {
        vaultType: activeVault,
        roundKey: `${activeVault === "diamond" ? "D" : "G"}-${dateVal}`,
        roundLabel: labelVal,
        dateLabel: dateVal,
        minWin: minVal,
        medianWin: medVal,
        maxWin: maxVal,
        rawNumbers: lastParsedRawNums,
        memo: memoVal,
        isSimulation: false,
      });

      if (!res.ok) {
        ctx.showToast?.(res.error, "error");
        return;
      }
      _draftRecommendations[activeVault] = [];
      rerenderPreserveScroll(true);
      const nextCount = st.historyRounds.filter((r) => r.vaultType === activeVault).length;
      ctx.showToast?.(
        nextCount >= 3
          ? `당첨 데이터 저장 완료! (누적 ${nextCount}R — 자가 고도화 모델로 Sweet Spot이 보정되었습니다)`
          : `당첨 데이터 저장 완료! (누적 ${nextCount}/3R — 3라운드 누적 시 자가 고도화 활성)`,
        "success"
      );
    });

    // Delete single history round
    root.querySelectorAll("[data-gr-del-hist]").forEach((btn) => {
      btn.addEventListener("click", () => {
        Store.deleteHistoryRound(st, btn.dataset.grDelHist);
        _draftRecommendations[activeVault] = [];
        rerenderPreserveScroll(true);
        ctx.showToast?.("라운드 당첨 이력을 삭제하고 예측 구간을 재계산했습니다.", "info");
      });
    });

    // Update sidebar badge immediately
    if (typeof ctx.onAfterChange === "function") {
      ctx.onAfterChange(st, model, activeInfo, usedCount);
    }
  }

  global.GoldrichView = {
    mount,
    tickTimers,
  };
})(typeof window !== "undefined" ? window : globalThis);
