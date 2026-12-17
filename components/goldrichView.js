// =========================================================================
// MapleStory 'Goldrich Secret Vault' (골드리치의 비밀금고) Dashboard & OCR Worksheet UI
// Depends on: window.GoldrichEngine, window.GoldrichStore, window.GoldrichOcr
// =========================================================================
(function (global) {
  "use strict";

  // Ephemeral in-memory state (draft picks & OCR worksheet session)
  const _draftRecommendations = {
    gold: [],
    diamond: [],
  };

  const _ws = {
    vaultType: "gold",
    roundLabel: "",
    dateLabel: "",
    memo: "",
    files: [], // { name, plateCount, count, status, error, previewUrl }
    numbers: [], // sorted unique numbers extracted in current worksheet
    isRunning: false,
    progressText: "",
    progressPct: 0,
    searchQuery: "",
    showAllChips: false,
  };

  let _activeRoot = null;
  let _activeCtx = null;
  let _pasteListenerBound = false;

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

  // ---------- SVG 1: Empirical Winning Probability Density Histogram ----------

  function renderDensityHistogramSvg(density, titleText) {
    if (!density || !density.hasDensity || !density.buckets.length) {
      return `<div class="gr-empty-box">실측 당첨 번호 목록(20개 이상)이 수집되면 구간별 당첨 확률 밀도 히스토그램이 표시됩니다.</div>`;
    }

    const buckets = density.buckets;
    const W = 740;
    const H = 220;
    const padL = 46;
    const padR = 16;
    const padT = 26;
    const padB = 38;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxRate = Math.max(5, ...buckets.map((b) => b.winRatePct)) * 1.15;

    const barGap = 8;
    const barW = Math.max(18, Math.floor((plotW - barGap * (buckets.length - 1)) / buckets.length));
    const totalBarsW = barW * buckets.length + barGap * (buckets.length - 1);
    const startX = padL + Math.max(0, Math.floor((plotW - totalBarsW) / 2));

    const yAt = (rate) => padT + plotH - (rate / maxRate) * plotH;

    const gridLines = [0, 0.25, 0.5, 0.75, 1].map((frac) => {
      const val = Math.round(maxRate * frac);
      const y = yAt(maxRate * frac).toFixed(1);
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="${frac === 0 ? "" : "3,4"}" />
        <text x="${padL - 7}" y="${Number(y) + 4}" text-anchor="end" fill="#94a3b8" font-size="10" font-weight="700">${val}%</text>
      `;
    });

    const barsSvg = buckets
      .map((b, idx) => {
        const x = startX + idx * (barW + barGap);
        const y = yAt(b.winRatePct);
        const bh = Math.max(3, padT + plotH - y);
        const isPeak = density.peakBucket && b.lo === density.peakBucket.lo;
        const isHigh = b.winRatePct >= (density.peakBucket?.winRatePct || 0) * 0.6;
        const fill = isPeak
          ? "url(#grPeakGrad)"
          : isHigh
          ? "rgba(52, 211, 153, 0.68)"
          : "rgba(56, 189, 248, 0.45)";
        const stroke = isPeak ? "#fde68a" : isHigh ? "#34d399" : "#38bdf8";

        return `
          <g>
            <rect x="${x}" y="${y.toFixed(1)}" width="${barW}" height="${bh.toFixed(1)}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${isPeak ? "1.6" : "1"}">
              <title>${esc(b.rangeLabel)}: ${b.count}명 당첨 (구간 폭 ${b.width.toLocaleString()} · 당첨률 ${b.winRatePct}%)</title>
            </rect>
            <text x="${(x + barW / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" fill="${isPeak ? "#fde68a" : "#e2e8f0"}" font-size="10" font-weight="800">${b.winRatePct}%</text>
            <text x="${(x + barW / 2).toFixed(1)}" y="${H - 20}" text-anchor="middle" fill="#cbd5e1" font-size="10" font-weight="700">${esc(b.label)}</text>
            <text x="${(x + barW / 2).toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="#64748b" font-size="9.2">${b.count}명</text>
          </g>
        `;
      })
      .join("");

    return `
      <div class="gr-chart-wrap">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:12.5px;color:#e2e8f0;">${esc(titleText || "📈 구간별 실제 당첨 확률 밀도 (당첨 수 ÷ 구간 폭)")}</strong>
          <span class="world-chip">분석 표본 ${density.sampleCount.toLocaleString()}개 · 최고 밀집 ${esc(density.peakBucket?.rangeLabel || "-")} (${density.peakBucket?.winRatePct || 0}%)</span>
        </div>
        <svg viewBox="0 0 ${W} ${H}" class="gr-chart-svg" role="img" aria-label="구간별 당첨 확률 밀도 히스토그램">
          <defs>
            <linearGradient id="grPeakGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#fbbf24" />
              <stop offset="100%" stop-color="#34d399" />
            </linearGradient>
          </defs>
          ${gridLines.join("")}
          ${barsSvg}
        </svg>
      </div>
    `;
  }

  // ---------- SVG 2: Empirical Last-Digit (0~9) Distribution ----------

  function renderLastDigitBarsHtml(density) {
    if (!density || !density.hasDensity || !density.lastDigits.length) return "";
    const maxCnt = Math.max(1, ...density.lastDigits.map((d) => d.count));
    return `
      <div class="gr-ld-box">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <strong style="font-size:12.5px;color:#e2e8f0;">🔢 실측 당첨번호 끝자리(0~9) 분포</strong>
          <span class="section-sub">유리 TOP 3: <strong style="color:#6ee7b7;">${density.topLastDigits.join(", ")}</strong> · 불리: <strong style="color:#fda4af;">${density.lowLastDigits.join(", ")}</strong></span>
        </div>
        <div class="gr-ld-grid">
          ${density.lastDigits
            .map((d) => {
              const hPct = Math.round((d.count / maxCnt) * 100);
              const cls = d.weight >= 1.08 ? "is-high" : d.weight <= 0.85 ? "is-low" : "";
              return `
                <div class="gr-ld-col ${cls}" title="끝자리 ${d.digit}: ${d.count}개 (${d.pct}%, 가중치 ×${d.weight})">
                  <span class="gr-ld-cnt">${d.count}</span>
                  <div class="gr-ld-bar-track">
                    <div class="gr-ld-bar-fill" style="height:${hPct}%;"></div>
                  </div>
                  <strong class="gr-ld-dig">${d.digit}</strong>
                  <span class="gr-ld-wt">×${d.weight.toFixed(2)}</span>
                </div>`;
            })
            .join("")}
        </div>
      </div>
    `;
  }

  // ---------- SVG 3: Round Trend Band Chart ----------

  function renderBandChartSvg(model, entriesByRound, currentRoundInfo, currentEntries) {
    const rounds = model.rounds || [];
    const W = 760;
    const H = 250;
    const padL = 62;
    const padR = 24;
    const padT = 22;
    const padB = 38;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const cols = rounds.map((r, i) => ({
      key: r.roundKey,
      label: r.roundLabel ? r.roundLabel.replace(/\s*\((시뮬|실측)\)/, "") : `${i + 1}R`,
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
    }));

    cols.push({
      key: currentRoundInfo.roundKey,
      label: "다음 예측",
      min: model.zones.core[0],
      med: model.estMedian,
      max: model.zones.core[1],
      entries: Array.isArray(currentEntries) ? currentEntries : [],
      isForecast: true,
    });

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
      yMax = 15000;
    }
    const ySpan = Math.max(1000, yMax - yMin);
    const domainMin = Math.max(0, Math.floor((yMin - ySpan * 0.12) / 500) * 500);
    const domainMax = Math.ceil((yMax + ySpan * 0.14) / 500) * 500;
    const domainSpan = Math.max(1000, domainMax - domainMin);

    const xAt = (idx) => {
      if (cols.length === 1) return padL + plotW / 2;
      return padL + (plotW / (cols.length - 1)) * idx;
    };
    const yAt = (val) => padT + plotH - ((val - domainMin) / domainSpan) * plotH;

    const gridLines = [];
    for (let t = 0; t <= 4; t++) {
      const val = Math.round(domainMin + (domainSpan * t) / 4);
      const y = yAt(val).toFixed(1);
      gridLines.push(`
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(148,163,184,0.14)" stroke-dasharray="${t === 0 ? "" : "3,4"}" />
        <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" fill="#94a3b8" font-size="10.5" font-weight="700">${esc(formatShortNum(val))}</text>
      `);
    }

    let bandAreaSvg = "";
    const histCols = cols.filter((c) => !c.isForecast);
    if (histCols.length >= 2) {
      const topPts = histCols.map((c, idx) => `${xAt(idx).toFixed(1)},${yAt(c.max).toFixed(1)}`);
      const botPts = histCols
        .slice()
        .reverse()
        .map((c, rIdx) => `${xAt(histCols.length - 1 - rIdx).toFixed(1)},${yAt(c.min).toFixed(1)}`);
      const fillCol = model.vaultType === "diamond" ? "rgba(56,189,248,0.16)" : "rgba(251,191,36,0.16)";
      const strokeCol = model.vaultType === "diamond" ? "#38bdf8" : "#fbbf24";
      bandAreaSvg += `<polygon points="${topPts.concat(botPts).join(" ")}" fill="${fillCol}" />`;

      const maxPath = histCols.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(c.max).toFixed(1)}`).join(" ");
      const minPath = histCols.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(c.min).toFixed(1)}`).join(" ");
      const medPath = histCols.map((c, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)},${yAt(c.med).toFixed(1)}`).join(" ");
      bandAreaSvg += `
        <path d="${maxPath}" fill="none" stroke="${strokeCol}" stroke-width="1.6" stroke-opacity="0.7" />
        <path d="${minPath}" fill="none" stroke="${strokeCol}" stroke-width="1.6" stroke-opacity="0.7" />
        <path d="${medPath}" fill="none" stroke="#e2e8f0" stroke-width="2" stroke-dasharray="5,3" />
      `;
    }
    if (histCols.length >= 1) {
      const lastIdx = histCols.length - 1;
      const forecastIdx = cols.length - 1;
      bandAreaSvg += `
        <line x1="${xAt(lastIdx).toFixed(1)}" y1="${yAt(histCols[lastIdx].med).toFixed(1)}"
              x2="${xAt(forecastIdx).toFixed(1)}" y2="${yAt(cols[forecastIdx].med).toFixed(1)}"
              stroke="#34d399" stroke-width="2" stroke-dasharray="4,4" />
      `;
    }

    const colSvg = cols
      .map((c, idx) => {
        const cx = xAt(idx);
        const yTop = yAt(c.max);
        const yBot = yAt(c.min);
        const yMed = yAt(c.med);
        const barW = c.isForecast ? 30 : 20;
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
        <div style="font-size:12.5px;font-weight:800;color:#e2e8f0;">📊 라운드별 당첨 범위 추이 &amp; 내 응모 번호 위치</div>
        <svg viewBox="0 0 ${W} ${H}" class="gr-chart-svg" role="img" aria-label="라운드별 당첨 번호 범위 추이 차트">
          ${gridLines.join("")}
          ${bandAreaSvg}
          ${colSvg}
        </svg>
        <div class="gr-chart-legend">
          <span><i class="gr-leg-box" style="background:${model.vaultType === "diamond" ? "rgba(56,189,248,0.4)" : "rgba(251,191,36,0.4)"};border-color:${model.vaultType === "diamond" ? "#38bdf8" : "#fbbf24"};"></i>실측 당첨 범위 (최소~최대 컷)</span>
          <span><i class="gr-leg-box" style="background:rgba(52,211,153,0.3);border-color:#34d399;border-style:dashed;"></i>보정 예측 구간 (Sweet Spot)</span>
          <span><i class="gr-leg-dot" style="background:#34d399;"></i>내 응모 (구간 내)</span>
          <span><i class="gr-leg-dot" style="background:#fb923c;"></i>최소 컷 미만</span>
          <span><i class="gr-leg-dot" style="background:#f43f5e;"></i>최대 컷 초과</span>
        </div>
      </div>
    `;
  }

  // ---------- Live Countdown Tick ----------

  function tickTimers() {
    if (!_activeRoot || !global.GoldrichEngine) return;
    const goldEl = _activeRoot.querySelector("#grTimerGold");
    const diaEl = _activeRoot.querySelector("#grTimerDiamond");
    if (goldEl) goldEl.textContent = global.GoldrichEngine.getVaultRoundInfo("gold").remainingText;
    if (diaEl) diaEl.textContent = global.GoldrichEngine.getVaultRoundInfo("diamond").remainingText;
  }

  function ensureDrafts(vaultType, model, st, currentEntries) {
    const Engine = global.GoldrichEngine;
    const remainSlots = Math.max(1, Engine.MAX_TICKETS - currentEntries.length);
    let list = _draftRecommendations[vaultType];
    if (!Array.isArray(list) || list.length === 0) {
      list = Engine.generatePortfolio(
        model,
        st.portfolio,
        remainSlots,
        currentEntries,
        st.antiBias,
        st.useEmpiricalWeights
      );
      _draftRecommendations[vaultType] = list;
    } else {
      const submittedSet = new Set(currentEntries);
      _draftRecommendations[vaultType] = list.filter((item) => !submittedSet.has(item.num));
    }
    return _draftRecommendations[vaultType];
  }

  // ---------- OCR Queue Processor for Worksheet ----------

  async function processUploadedFiles(fileList, st, rerenderFn) {
    const Ocr = global.GoldrichOcr;
    if (!Ocr || !_activeCtx) return;
    const imgs = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (!imgs.length) {
      _activeCtx.showToast?.("이미지 파일(PNG, JPG, WebP)을 업로드하거나 붙여넣어 주세요.", "warn");
      return;
    }
    if (_ws.isRunning) {
      _activeCtx.showToast?.("이미 OCR 인식이 진행 중입니다. 완료 후 추가해주세요.", "warn");
      return;
    }

    _ws.isRunning = true;
    const existingSet = new Set(_ws.numbers);
    const totalFiles = imgs.length;

    const startIdx = _ws.files.length;
    for (const f of imgs) {
      _ws.files.push({
        name: f.name || `capture_${Date.now()}.png`,
        plateCount: 0,
        count: 0,
        status: "pending",
        error: "",
      });
    }
    rerenderFn();

    let totalNewlyAdded = 0;

    for (let i = 0; i < totalFiles; i++) {
      const file = imgs[i];
      const rec = _ws.files[startIdx + i];
      rec.status = "running";
      _ws.progressText = `이미지 ${i + 1} / ${totalFiles} (${rec.name}) 명판 탐지 & OCR 중...`;
      _ws.progressPct = Math.round((i / totalFiles) * 100);
      rerenderFn();

      try {
        const res = await Ocr.recognizeScreenshot(file, {
          getWorkerFn: _activeCtx.getTesseractWorker,
          vaultHint: st.activeVault,
          onProgress: (p) => {
            const subFrac = p.total > 0 ? p.done / p.total : 0;
            _ws.progressPct = Math.round(((i + subFrac) / totalFiles) * 100);
            _ws.progressText = `이미지 ${i + 1}/${totalFiles} (${rec.name}) — ${p.done}/${p.total} 명판 인식 중...`;
            const bar = _activeRoot?.querySelector("#grOcrProgBar");
            const txt = _activeRoot?.querySelector("#grOcrProgText");
            if (bar) bar.style.width = `${_ws.progressPct}%`;
            if (txt) txt.textContent = _ws.progressText;
          },
        });
        rec.plateCount = res.plateCount;
        rec.count = res.numbers.length;
        rec.status = "done";
        for (const n of res.numbers) {
          if (!existingSet.has(n)) {
            existingSet.add(n);
            totalNewlyAdded++;
          }
        }
        _ws.numbers = Array.from(existingSet).sort((a, b) => a - b);
      } catch (err) {
        rec.status = "error";
        rec.error = err?.message || "인식 오류";
      }
      rerenderFn();
    }

    _ws.isRunning = false;
    _ws.progressPct = 100;
    _ws.progressText = `완료! 총 ${totalFiles}장 처리 · 고유 당첨번호 ${_ws.numbers.length.toLocaleString()}개 확보 (신규 +${totalNewlyAdded}개)`;
    rerenderFn();
    _activeCtx.showToast?.(
      `캡쳐 ${totalFiles}장 OCR 완료! 신규 ${totalNewlyAdded}개 추가 (작업 시트 총 ${_ws.numbers.length}개)`,
      "success"
    );
  }

  // ---------- Worksheet HTML Builder ----------

  function renderWorksheetBodyHtml(st, activeInfo) {
    const Engine = global.GoldrichEngine;
    const Ocr = global.GoldrichOcr;
    const nums = _ws.numbers || [];
    const outliers = Ocr ? Ocr.detectOutliers(nums) : new Set();
    const wsDensity = Engine.analyzeEmpiricalDensity(nums, 1);

    // Filter chips by search query
    const q = String(_ws.searchQuery || "").trim();
    const filtered = q ? nums.filter((n) => String(n).includes(q)) : nums;
    const limit = _ws.showAllChips ? filtered.length : Math.min(filtered.length, 150);
    const visibleNums = filtered.slice(0, limit);

    // Preview next-round shifted prediction from current worksheet numbers
    const shiftMult = 1 + (Number(st.metaShiftPct) || 0) / 100;
    const predQ35 = wsDensity.hasDensity ? Engine.clampNum(Math.round(Engine.quantile(nums, 0.35) * shiftMult)) : 0;
    const predMax = wsDensity.hasDensity ? Engine.clampNum(Math.round(wsDensity.max * shiftMult)) : 0;
    const predMed = wsDensity.hasDensity ? Engine.clampNum(Math.round(wsDensity.median * shiftMult)) : 0;

    return `
      <div class="gr-ws-stack">
        <!-- Step 1: Multi-Capture Upload & Paste Dropzone -->
        <section class="winter-section-panel">
          <div class="winter-panel-head">
            <h3>📷 1단계. 인게임 당첨 결과 캡쳐본 다중 업로드 (자동 숫자 OCR)</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn-ghost btn-xs" id="btnWsLoadRound1" title="이미 분석된 황금 1회차 실측 985개 번호를 작업 시트로 불러와 분포 분석을 확인합니다">📥 1회차 실측 985개 시트로 불러오기</button>
              ${nums.length > 0 ? `<button type="button" class="btn-ghost btn-xs" id="btnWsClearAll" style="color:var(--accent-rose);">작업 시트 비우기</button>` : ""}
            </div>
          </div>
          <div class="winter-panel-body">
            <div class="gr-dropzone ${_ws.isRunning ? "is-busy" : ""}" id="grOcrDropzone" tabindex="0">
              <div class="gr-dz-icon">🖼️</div>
              <div class="gr-dz-title">여기에 당첨 결과 캡쳐본을 <strong>드래그 앤 드롭</strong>하거나 <strong>Ctrl+V</strong>로 붙여넣으세요</div>
              <div class="section-sub">단일 캡쳐본 · 여러 장 동시 업로드(순서 무관) · 여러 장을 하나로 합친 큰 이미지 모두 황금/다이아 명판을 자동 탐지해 숫자를 추출합니다.</div>
              <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px;">
                <label class="btn-primary btn-xs" style="cursor:pointer;">
                  📂 캡쳐 이미지 여러 장 선택
                  <input type="file" id="fileGrOcrInput" accept="image/*" multiple style="display:none;" />
                </label>
              </div>
            </div>

            ${
              _ws.isRunning || _ws.progressText
                ? `
                  <div class="gr-ocr-progress">
                    <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
                      <span id="grOcrProgText">${esc(_ws.progressText)}</span>
                      <strong>${_ws.progressPct}%</strong>
                    </div>
                    <div class="arc-prog-track" style="height:8px;">
                      <div class="arc-prog-fill" id="grOcrProgBar" style="width:${_ws.progressPct}%;"></div>
                    </div>
                  </div>`
                : ""
            }

            ${
              _ws.files.length > 0
                ? `
                  <div class="gr-file-queue">
                    ${_ws.files
                      .map(
                        (f) => `
                      <span class="gr-file-pill status-${esc(f.status)}">
                        <span>${f.status === "done" ? "✓" : f.status === "running" ? "⏳" : f.status === "error" ? "✕" : "•"}</span>
                        <span>${esc(f.name)}</span>
                        ${f.status === "done" ? `<b>${f.count}개 (${f.plateCount}명판)</b>` : f.error ? `<b>${esc(f.error)}</b>` : ""}
                      </span>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
          </div>
        </section>

        <!-- Step 2: Interactive Extracted Numbers Worksheet -->
        <section class="winter-section-panel">
          <div class="winter-panel-head">
            <h3>📋 2단계. 인식 번호 검수 &amp; 편집 작업 시트 (${nums.length.toLocaleString()}개)</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              ${
                outliers.size > 0
                  ? `<button type="button" class="btn-ghost btn-xs" id="btnWsDropOutliers" style="color:#fde68a;border-color:rgba(251,191,36,0.5);">⚠ 이상치 의심 ${outliers.size}개 일괄 제거</button>`
                  : `<span class="gr-ab-badge pass">✓ 이상치 없음</span>`
              }
              <button type="button" class="btn-ghost btn-xs" id="btnWsCopyList" ${nums.length === 0 ? "disabled" : ""}>📋 번호 전체 복사</button>
            </div>
          </div>
          <div class="winter-panel-body">
            <!-- Stats Strip -->
            <div class="gr-ws-stats-grid">
              <div class="gr-ws-stat"><span>추출 고유 번호</span><strong>${nums.length.toLocaleString()}개</strong></div>
              <div class="gr-ws-stat"><span>최소값 (1등)</span><strong>${nums.length ? wsDensity.min.toLocaleString() : "-"}</strong></div>
              <div class="gr-ws-stat"><span>Q25 (하위 25%)</span><strong>${wsDensity.hasDensity ? wsDensity.q25.toLocaleString() : "-"}</strong></div>
              <div class="gr-ws-stat"><span>중앙값 (50%)</span><strong style="color:#7dd3fc;">${wsDensity.hasDensity ? wsDensity.median.toLocaleString() : "-"}</strong></div>
              <div class="gr-ws-stat"><span>Q75 (상위 25%)</span><strong>${wsDensity.hasDensity ? wsDensity.q75.toLocaleString() : "-"}</strong></div>
              <div class="gr-ws-stat"><span>최대 당첨 컷</span><strong style="color:#fde68a;">${nums.length ? wsDensity.max.toLocaleString() : "-"}</strong></div>
            </div>

            <!-- Add / Paste / Filter Toolbar -->
            <div class="gr-ws-toolbar">
              <div class="gr-manual-row" style="flex:1;min-width:220px;">
                <input type="text" id="wsAddNumInput" class="arc-input" style="font-size:12.5px;padding:7px 10px;" placeholder="누락 번호 추가 (쉼표·공백 구분 여러 개 가능)" />
                <button type="button" class="btn-primary btn-xs" id="btnWsAddNum">+ 추가</button>
              </div>
              <input type="text" id="wsSearchInput" class="arc-input" style="width:180px;font-size:12.5px;padding:7px 10px;" value="${esc(_ws.searchQuery)}" placeholder="🔍 시트 내 숫자 검색..." />
            </div>

            <!-- Editable Chip Sheet -->
            ${
              nums.length === 0
                ? `<div class="gr-empty-box">아직 작업 시트에 추출된 당첨 번호가 없습니다.<br/>위 드롭존에 캡쳐본을 올리거나, <strong>📥 1회차 실측 985개 시트로 불러오기</strong>를 눌러 분석 시트를 바로 체험해보세요.</div>`
                : `
                  <div class="gr-ws-chip-grid" id="grWsChipGrid">
                    ${visibleNums
                      .map((n) => {
                        const isOut = outliers.has(n);
                        return `
                          <div class="gr-ws-chip ${isOut ? "is-outlier" : ""}" title="${isOut ? "이상치 의심 (클릭해 수정 또는 삭제)" : "클릭해 숫자 수정"}">
                            <button type="button" class="gr-ws-chip-val" data-ws-edit="${n}">${n.toLocaleString()}</button>
                            <button type="button" class="gr-ws-chip-del" data-ws-del="${n}" title="제거">✕</button>
                          </div>`;
                      })
                      .join("")}
                  </div>
                  ${
                    filtered.length > limit
                      ? `<div style="text-align:center;margin-top:8px;">
                          <button type="button" class="btn-ghost btn-xs" id="btnWsShowAll">전체 ${filtered.length.toLocaleString()}개 모두 펼치기 (현재 ${limit}개 표시 중)</button>
                        </div>`
                      : _ws.showAllChips && filtered.length > 150
                      ? `<div style="text-align:center;margin-top:8px;">
                          <button type="button" class="btn-ghost btn-xs" id="btnWsCollapseChips">150개만 간략히 보기</button>
                        </div>`
                      : ""
                  }`
            }
          </div>
        </section>

        <!-- Step 3: Empirical Density Inference & Commit to Self-Refining Model -->
        <section class="winter-section-panel">
          <div class="winter-panel-head">
            <h3>🧠 3단계. 추출 번호 밀도 유추 &amp; 추천 엔진 정확도 고도화 반영</h3>
            <span class="world-chip">실측 표본 ${nums.length.toLocaleString()}개 기반</span>
          </div>
          <div class="winter-panel-body">
            ${renderDensityHistogramSvg(wsDensity, "📈 작업 시트 구간별 실제 당첨 확률 밀도 (높을수록 당첨 확률↑)")}
            ${renderLastDigitBarsHtml(wsDensity)}

            <div class="gr-ws-commit-box">
              <div class="gr-form-grid-3">
                <label class="arc-field">
                  <span class="arc-field-label">저장할 라운드 라벨</span>
                  <input type="text" id="wsSaveLabel" class="arc-input" value="${esc(_ws.roundLabel || activeInfo.roundLabel)}" placeholder="예: 황금 2라운드 (실측)" />
                </label>
                <label class="arc-field">
                  <span class="arc-field-label">라운드 날짜 (YYYY-MM-DD)</span>
                  <input type="text" id="wsSaveDate" class="arc-input" value="${esc(_ws.dateLabel || activeInfo.dateLabel)}" placeholder="2026-12-18" />
                </label>
                <label class="arc-field">
                  <span class="arc-field-label">메모 (선택)</span>
                  <input type="text" id="wsSaveMemo" class="arc-input" value="${esc(_ws.memo)}" placeholder="예: 캡쳐 15장 OCR 자동 추출" />
                </label>
              </div>

              ${
                wsDensity.hasDensity
                  ? `
                    <div class="gr-ws-preview-bar">
                      <div>
                        <strong>🎯 이 데이터 반영 시 다음 라운드 유추 핵심 구간 (메타 이동 ${st.metaShiftPct >= 0 ? "+" : ""}${st.metaShiftPct}%):</strong>
                        <span style="color:#6ee7b7;font-weight:800;margin-left:6px;">${predQ35.toLocaleString()} ~ ${predMax.toLocaleString()}</span>
                        <span class="section-sub" style="margin-left:6px;">(예상 중앙 ${predMed.toLocaleString()} · 유리 끝자리 [${wsDensity.topLastDigits.join(", ")}])</span>
                      </div>
                      <button type="button" class="btn-primary btn-xs" id="btnWsCommitToModel" ${nums.length < 3 ? "disabled" : ""}>
                        ✅ 라운드 이력 저장 &amp; 추천 엔진 즉시 고도화
                      </button>
                    </div>`
                  : `<div style="display:flex;justify-content:flex-end;margin-top:8px;">
                      <button type="button" class="btn-primary btn-xs" id="btnWsCommitToModel" ${nums.length < 1 ? "disabled" : ""}>
                        ✅ 라운드 이력 저장 &amp; 추천 엔진 반영
                      </button>
                    </div>`
              }
            </div>
          </div>
        </section>
      </div>
    `;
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
    const activeSubTab = st.activeSubTab || "dashboard";
    const spec = Engine.VAULT_SPECS[activeVault];
    const goldInfo = Engine.getVaultRoundInfo("gold");
    const diaInfo = Engine.getVaultRoundInfo("diamond");
    const activeInfo = activeVault === "diamond" ? diaInfo : goldInfo;

    const currentEntries = Store.getEntriesForRound(st, activeInfo.roundKey);
    const usedCount = currentEntries.length;
    const remainTickets = Math.max(0, Engine.MAX_TICKETS - usedCount);

    const model = Engine.buildRefinedModel(activeVault, st.historyRounds, st.entriesByRound, {
      metaShiftPct: st.metaShiftPct,
    });
    const drafts = ensureDrafts(activeVault, model, st, currentEntries);
    const selectedDraftCount = drafts.filter((d) => d.selected).length;

    const hasSim = Store.hasSimulationData(st);
    const piggyChecked =
      typeof ctx.getPiggyChecked === "function"
        ? Boolean(ctx.getPiggyChecked())
        : st.piggyBankCheckedDate === goldInfo.dateLabel;

    const pSum = st.portfolio.aggressive + st.portfolio.core + st.portfolio.insurance || 15;
    const aggPct = Math.round((st.portfolio.aggressive / pSum) * 100);
    const corePct = Math.round((st.portfolio.core / pSum) * 100);
    const insPct = Math.max(0, 100 - aggPct - corePct);

    const vaultHistory = model.rounds.slice().reverse();

    const dashboardBodyHtml = `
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
              <div class="section-sub">상위 등수 노림수 · 중저밀집 구간</div>
            </div>

            <div class="gr-zone-card tier-core">
              <div class="gr-zone-head">
                <span class="gr-tier-dot core"></span>
                <strong>핵심 밀집 예측 (Sweet Spot)</strong>
                <span class="gr-zone-cnt">${st.portfolio.core}장 (${corePct}%)</span>
              </div>
              <div class="gr-zone-range" id="grZoneCore">${model.zones.core[0].toLocaleString()} ~ ${model.zones.core[1].toLocaleString()}</div>
              <div class="section-sub">예상 중앙 <strong>${model.estMedian.toLocaleString()}</strong> · 예상 컷 <strong>${model.estMax.toLocaleString()}</strong></div>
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
              ${
                model.roundCount === 1 && model.hasEmpiricalRaw
                  ? `
                    <div class="gr-meta-shift-row">
                      <label style="display:inline-flex;align-items:center;gap:8px;font-size:11.5px;font-weight:700;color:#bae6fd;">
                        <span>⚙️ 다음 라운드 메타 이동 보정:</span>
                        <input type="range" min="-20" max="40" step="2" value="${st.metaShiftPct}" id="slGrMetaShift" style="width:120px;accent-color:#38bdf8;" />
                        <strong id="lblGrMetaShift" style="color:#fde68a;min-width:42px;">${st.metaShiftPct >= 0 ? "+" : ""}${st.metaShiftPct}%</strong>
                      </label>
                      <label class="gr-ab-chip" style="border-color:rgba(52,211,153,0.4);">
                        <input type="checkbox" id="chkGrEmpWeights" ${st.useEmpiricalWeights ? "checked" : ""} />
                        실측 밀도·끝자리 가중치 반영
                      </label>
                    </div>`
                  : model.hasEmpiricalRaw
                  ? `
                    <div class="gr-meta-shift-row">
                      <label class="gr-ab-chip" style="border-color:rgba(52,211,153,0.4);">
                        <input type="checkbox" id="chkGrEmpWeights" ${st.useEmpiricalWeights ? "checked" : ""} />
                        실측 밀도·끝자리 가중치 반영
                      </label>
                    </div>`
                  : ""
              }
            </div>
            <div class="gr-conf-box">
              <div style="font-size:11px;color:var(--text-muted);font-weight:700;">모델 신뢰도</div>
              <div class="gr-conf-val">${model.confidencePct}%</div>
              <div style="font-size:10.5px;color:var(--text-secondary);">누적 ${model.roundCount}R${model.totalRawCount ? ` · ${model.totalRawCount.toLocaleString()}개` : ""}</div>
            </div>
          </div>
        </section>

        <!-- Section A & B: Recommendation Engine + My Submitted Numbers -->
        <div class="gr-main-split">
          <section class="winter-section-panel">
            <div class="winter-panel-head">
              <h3>🎲 A. 최적 번호 추천 엔진 (포트폴리오 분배)</h3>
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn-primary btn-xs" id="btnGrGenerate">🎲 번호 새로 추천 (${remainTickets > 0 ? `${remainTickets}장` : "15장"})</button>
              </div>
            </div>
            <div class="winter-panel-body">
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
                  <div style="width:${aggPct}%;background:#fb923c;"></div>
                  <div style="width:${corePct}%;background:#34d399;"></div>
                  <div style="width:${insPct}%;background:#38bdf8;"></div>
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

                <div class="gr-antibias-row">
                  <span style="font-size:11.5px;font-weight:800;color:#bae6fd;">🛡️ 심리 회피 필터:</span>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidRoundEnd" ${st.antiBias.avoidRoundEnd ? "checked" : ""} />끝자리 0·5 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidDate" ${st.antiBias.avoidDate ? "checked" : ""} />생일·연도 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidRepeat" ${st.antiBias.avoidRepeat ? "checked" : ""} />반복·대칭 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidSequential" ${st.antiBias.avoidSequential ? "checked" : ""} />연속수 제외</label>
                  <label class="gr-ab-chip"><input type="checkbox" data-gr-ab="avoidMeme" ${st.antiBias.avoidMeme ? "checked" : ""} />밈·인기수 제외</label>
                </div>
              </div>

              <div class="gr-rec-actions">
                <span class="section-sub">카드 클릭 선택/해제 · ↻ 개별 재생성 · 📋 숫자 복사</span>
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
                            <span class="gr-ab-badge ${item.antiBias?.passed ? "pass" : "warn"}">${
                            item.empTag ? esc(item.empTag) : item.antiBias?.passed ? "✓ 회피통과" : esc((item.antiBias?.reasons || [])[0] || "주의")
                          }</span>
                            <div class="gr-rec-mini-btns">
                              <button type="button" class="gr-icon-btn" data-gr-copy-num="${item.num}" title="숫자 복사">📋</button>
                              <button type="button" class="gr-icon-btn" data-gr-reroll="${idx}" title="개별 재생성">↻</button>
                            </div>
                          </div>
                        </div>`
                        )
                        .join("")
                }
              </div>
            </div>
          </section>

          <section class="winter-section-panel">
            <div class="winter-panel-head">
              <h3>📝 내 응모 번호 (${esc(activeInfo.roundLabel)})</h3>
              <span class="panel-count">${usedCount} / 15회</span>
            </div>
            <div class="winter-panel-body">
              <div class="gr-manual-row">
                <input type="text" id="grManualInput" class="arc-input" placeholder="직접 입력 (예: 8417 또는 7913, 9426)" autocomplete="off" />
                <button type="button" class="btn-primary btn-xs" id="btnGrAddManual" ${remainTickets === 0 ? "disabled" : ""}>+ 등록</button>
              </div>
              <div class="section-sub">1 ~ 9,999,999 범위 · 중복 자동 방지 · 클릭 시 숫자 복사</div>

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
                              <i class="gr-tier-dot ${tierCls}"></i>
                              <button type="button" class="gr-entry-num-btn" data-gr-copy-num="${num}" title="클릭해서 숫자 복사">${num.toLocaleString()}</button>
                              ${
                                !ab.passed
                                  ? `<span class="gr-ab-badge warn">⚠ ${esc(ab.reasons[0])}</span>`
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

        <!-- Section C: Density Histogram + Band Chart + Round Winning Data Collection -->
        <section class="winter-section-panel">
          <div class="winter-panel-head">
            <h3>📊 B. 실측 당첨 밀도 분석 · 라운드 추이 &amp; 이력 관리</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
              <span class="world-chip">${esc(spec.name)} 누적 ${model.roundCount}R${model.totalRawCount ? ` (${model.totalRawCount.toLocaleString()}개)` : ""}</span>
              <button type="button" class="btn-primary btn-xs" data-gr-subtab="worksheet">📷 캡쳐본 OCR로 새 라운드 추가</button>
            </div>
          </div>
          <div class="winter-panel-body">
            ${
              model.density?.hasDensity
                ? `<div class="gr-dual-charts">
                    ${renderDensityHistogramSvg(model.density, `📈 ${spec.name} 실측 구간별 당첨 확률 밀도`)}
                    ${renderBandChartSvg(model, st.entriesByRound, activeInfo, currentEntries)}
                  </div>
                  ${renderLastDigitBarsHtml(model.density)}`
                : renderBandChartSvg(model, st.entriesByRound, activeInfo, currentEntries)
            }

            <div class="gr-collect-grid">
              <div class="gr-collect-card">
                <h4 style="font-size:13.5px;font-weight:800;margin-bottom:6px;">📥 종료 라운드 수동 입력 / 텍스트 붙여넣기</h4>
                <div class="gr-form-grid">
                  <label class="arc-field">
                    <span class="arc-field-label">라운드 라벨</span>
                    <input type="text" id="grHistLabel" class="arc-input" value="${esc(activeInfo.roundLabel)}" />
                  </label>
                  <label class="arc-field">
                    <span class="arc-field-label">라운드 날짜 (YYYY-MM-DD)</span>
                    <input type="text" id="grHistDate" class="arc-input" value="${esc(activeInfo.dateLabel)}" />
                  </label>
                </div>
                <div class="gr-form-grid-3" style="margin-top:8px;">
                  <label class="arc-field">
                    <span class="arc-field-label">최소 당첨 번호 *</span>
                    <input type="number" id="grHistMin" class="arc-input" min="1" max="9999999" placeholder="예: 2025" />
                  </label>
                  <label class="arc-field">
                    <span class="arc-field-label">중앙값 (자동)</span>
                    <input type="number" id="grHistMed" class="arc-input" min="1" max="9999999" placeholder="자동 계산" />
                  </label>
                  <label class="arc-field">
                    <span class="arc-field-label">최대 당첨 컷 *</span>
                    <input type="number" id="grHistMax" class="arc-input" min="1" max="9999999" placeholder="예: 10326" />
                  </label>
                </div>
                <div style="margin-top:8px;">
                  <label class="arc-field">
                    <span class="arc-field-label">또는 당첨 번호 목록 텍스트 붙여넣기</span>
                    <textarea id="grHistPaste" class="gr-textarea" rows="2" placeholder="예: 2025, 2032, 2192, ... (붙여넣으면 최소/중앙/최대 자동 입력)"></textarea>
                  </label>
                  <div class="section-sub" id="grPastePreview" style="margin-top:4px;">캡쳐 이미지가 있다면 상단 <strong>📷 캡쳐 OCR 작업 시트</strong>에서 자동 추출하세요.</div>
                </div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:10px;flex-wrap:wrap;">
                  <input type="text" id="grHistMemo" class="arc-input" style="flex:1;min-width:160px;font-size:12.5px;padding:7px 10px;" placeholder="메모 (선택)" />
                  <button type="button" class="btn-primary btn-xs" id="btnGrSaveHistory">+ 저장 &amp; 모델 보정</button>
                </div>
              </div>

              <div class="gr-collect-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
                  <h4 style="font-size:13.5px;font-weight:800;">📚 수집된 ${esc(spec.name)} 당첨 이력 (${vaultHistory.length}건)</h4>
                  ${
                    activeVault === "gold" && !vaultHistory.some((r) => r.roundKey === "G-2026-12-17")
                      ? `<button type="button" class="btn-ghost btn-xs" id="btnGrRestoreR1">↺ 1회차 실측 복원</button>`
                      : ""
                  }
                </div>
                ${
                  vaultHistory.length === 0
                    ? `<div class="gr-empty-box">수집된 ${esc(spec.name)} 이력이 없습니다.<br/>상단 <strong>📷 캡쳐 OCR 작업 시트</strong>에 결과 캡쳐본을 올려 바로 분석해보세요.</div>`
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
                                    ${r.isSimulation ? `<span class="winter-scope-tag challenger">시뮬레이션</span>` : `<span class="gr-ab-badge pass">실측</span>`}
                                    ${rEntries.length ? `<span class="gr-ab-badge ${hits > 0 ? "pass" : "warn"}">내 응모 ${hits}/${rEntries.length} 구간내</span>` : ""}
                                  </div>
                                  <div class="gr-hist-nums">
                                    최소 <b>${r.minWin.toLocaleString()}</b> · 중앙 <b>${r.medianWin.toLocaleString()}</b> · 최대 컷 <b>${r.maxWin.toLocaleString()}</b>
                                    ${r.rawNumbers?.length ? `<small style="color:#7dd3fc;">(실측 ${r.rawNumbers.length.toLocaleString()}개)</small>` : ""}
                                  </div>
                                  ${r.memo ? `<div class="section-sub">${esc(r.memo)}</div>` : ""}
                                </div>
                                <div style="display:flex;gap:4px;">
                                  ${
                                    r.rawNumbers?.length
                                      ? `<button type="button" class="gr-icon-btn" data-gr-inspect-hist="${esc(r.id)}" title="작업 시트에서 상세 분석">🔍</button>`
                                      : ""
                                  }
                                  <button type="button" class="gr-icon-btn danger" data-gr-del-hist="${esc(r.id)}" title="삭제">✕</button>
                                </div>
                              </div>`;
                          })
                          .join("")}
                      </div>`
                }
              </div>
            </div>
          </div>
        </section>
    `;

    root.innerHTML = `
      <div class="gr-shell">
        <!-- Hero Header & Vault Switcher -->
        <section class="gr-hero ${activeVault === "diamond" ? "is-diamond" : "is-gold"}">
          <div class="gr-hero-top">
            <div>
              <div class="gr-hero-title">
                <h2>🏦 골드리치의 비밀금고 최적 번호 추천 &amp; 캡쳐 OCR 고도화</h2>
                <span class="gr-stage-pill ${model.isRefined ? "refined" : "initial"}">${esc(model.stageLabel)}</span>
                <span class="winter-dday-pill">신뢰도 ${model.confidencePct}% · 누적 ${model.roundCount}R</span>
              </div>
              <p class="section-sub" style="margin-top:4px;">최소 유일 양수 게임 (1 ~ 9,999,999 · 라운드당 최대 15회) · 캡쳐본 자동 숫자 OCR 작업 시트 + 실측 당첨 밀도·끝자리 분포 학습으로 정확도 지속 고도화</p>
            </div>
            <div class="gr-hero-actions">
              <button type="button" class="btn-ghost btn-xs ${hasSim ? "gr-btn-sim-active" : ""}" id="btnGrToggleSim">
                ${hasSim ? "🧪 시뮬레이션 제거" : "🧪 시뮬레이션 (더미 추가)"}
              </button>
              <button type="button" class="btn-ghost btn-xs" id="btnGrExportJson">💾 JSON 백업</button>
              <label class="btn-ghost btn-xs" style="cursor:pointer;display:inline-flex;align-items:center;">
                📂 불러오기
                <input type="file" id="fileGrImportJson" accept=".json,application/json" style="display:none;" />
              </label>
            </div>
          </div>

          <!-- Sub-Tab Bar (Dashboard vs OCR Analysis Worksheet) -->
          <div class="gr-subtab-bar" role="tablist">
            <button type="button" class="gr-subtab-btn ${activeSubTab === "dashboard" ? "active" : ""}" data-gr-subtab="dashboard">
              🎲 최적 번호 추천 &amp; 대시보드
            </button>
            <button type="button" class="gr-subtab-btn ${activeSubTab === "worksheet" ? "active" : ""}" data-gr-subtab="worksheet">
              📷 캡쳐 OCR &amp; 당첨 추론 작업 시트
              <span class="gr-subtab-badge">${_ws.numbers.length > 0 ? `${_ws.numbers.length.toLocaleString()}개` : "NEW"}</span>
            </button>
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

        ${activeSubTab === "worksheet" ? renderWorksheetBodyHtml(st, activeInfo) : dashboardBodyHtml}
      </div>
    `;

    const rerenderPreserveScroll = (regenDrafts = false) => {
      const prevScroll = root.scrollTop;
      if (regenDrafts) _draftRecommendations[st.activeVault] = [];
      ctx.setState(st, true);
      mount(root, ctx);
      root.scrollTop = prevScroll;
    };

    // ----- Shared Hero Events -----

    root.querySelectorAll("[data-gr-subtab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextTab = btn.dataset.grSubtab === "worksheet" ? "worksheet" : "dashboard";
        if (st.activeSubTab === nextTab) return;
        st.activeSubTab = nextTab;
        if (nextTab === "worksheet" && !_ws.roundLabel) {
          _ws.roundLabel = activeInfo.roundLabel;
          _ws.dateLabel = activeInfo.dateLabel;
        }
        rerenderPreserveScroll(false);
      });
    });

    root.querySelectorAll("[data-gr-vault]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextV = btn.dataset.grVault === "diamond" ? "diamond" : "gold";
        if (st.activeVault === nextV) return;
        st.activeVault = nextV;
        rerenderPreserveScroll(false);
      });
    });

    root.querySelector("#chkGrPiggyBank")?.addEventListener("change", (e) => {
      const checked = e.target.checked;
      st.piggyBankCheckedDate = checked ? goldInfo.dateLabel : "";
      ctx.setPiggyChecked?.(checked);
      ctx.setState(st, true);
      e.target.closest(".gr-piggy-check")?.classList.toggle("is-done", checked);
      ctx.showToast?.(checked ? "일일 첫 응모 저금통 부스터 수령을 체크했습니다." : "저금통 부스터 체크를 해제했습니다.", "info");
    });

    root.querySelector("#btnGrToggleSim")?.addEventListener("click", () => {
      if (Store.hasSimulationData(st)) {
        const removed = Store.removeSimulationData(st);
        _draftRecommendations.gold = [];
        _draftRecommendations.diamond = [];
        rerenderPreserveScroll(true);
        ctx.showToast?.(`시뮬레이션 더미 데이터 ${removed}라운드를 제거했습니다.`, "info");
      } else {
        const added = Store.injectSimulationData(st);
        _draftRecommendations.gold = [];
        _draftRecommendations.diamond = [];
        rerenderPreserveScroll(true);
        ctx.showToast?.(`시뮬레이션 더미 ${added}라운드를 추가했습니다! 다중 라운드 트렌드 보정을 확인하세요.`, "success");
      }
    });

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

    // ----- Dashboard Sub-Tab Events -----
    if (activeSubTab === "dashboard") {
      root.querySelector("#slGrMetaShift")?.addEventListener("change", (e) => {
        st.metaShiftPct = Number(e.target.value) || 0;
        rerenderPreserveScroll(true);
      });
      root.querySelector("#slGrMetaShift")?.addEventListener("input", (e) => {
        const v = Number(e.target.value) || 0;
        const lbl = root.querySelector("#lblGrMetaShift");
        if (lbl) lbl.textContent = `${v >= 0 ? "+" : ""}${v}%`;
      });

      root.querySelector("#chkGrEmpWeights")?.addEventListener("change", (e) => {
        st.useEmpiricalWeights = e.target.checked;
        rerenderPreserveScroll(true);
      });

      const applySliderChange = (changedKey, newVal) => {
        const v = Math.max(0, Math.min(15, Math.floor(Number(newVal) || 0)));
        const next = { ...st.portfolio, [changedKey]: v };
        const others = ["core", "insurance", "aggressive"].filter((k) => k !== changedKey);
        const rem = 15 - v;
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

      root.querySelector("#slGrAgg")?.addEventListener("change", (e) => applySliderChange("aggressive", e.target.value));
      root.querySelector("#slGrCore")?.addEventListener("change", (e) => applySliderChange("core", e.target.value));
      root.querySelector("#slGrIns")?.addEventListener("change", (e) => applySliderChange("insurance", e.target.value));

      root.querySelectorAll("[data-gr-preset]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const [a, c, i] = String(btn.dataset.grPreset || "3,9,3").split(",").map(Number);
          st.portfolio = { aggressive: a, core: c, insurance: i };
          rerenderPreserveScroll(true);
        });
      });

      root.querySelectorAll("[data-gr-ab]").forEach((chk) => {
        chk.addEventListener("change", () => {
          const key = chk.dataset.grAb;
          if (!key) return;
          st.antiBias[key] = chk.checked;
          rerenderPreserveScroll(true);
        });
      });

      root.querySelector("#btnGrGenerate")?.addEventListener("click", () => {
        const slots = remainTickets > 0 ? remainTickets : Engine.MAX_TICKETS;
        _draftRecommendations[activeVault] = Engine.generatePortfolio(
          model,
          st.portfolio,
          slots,
          currentEntries,
          st.antiBias,
          st.useEmpiricalWeights
        );
        rerenderPreserveScroll(false);
      });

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

      root.querySelectorAll("[data-gr-reroll]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const idx = Number(btn.dataset.grReroll);
          const list = _draftRecommendations[activeVault] || [];
          if (!list[idx]) return;
          const exclude = [...currentEntries, ...list.map((x) => x.num)];
          const fresh = Engine.rerollSinglePick(model, list[idx].tier, exclude, st.antiBias, st.useEmpiricalWeights);
          if (fresh) {
            list[idx] = fresh;
            list.sort((a, b) => a.num - b.num);
          }
          rerenderPreserveScroll(false);
        });
      });

      root.querySelectorAll("[data-gr-copy-num]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          copyToClipboard(btn.dataset.grCopyNum, ctx.showToast, "응모 번호");
        });
      });

      root.querySelector("#btnGrSelectAll")?.addEventListener("click", () => {
        const list = _draftRecommendations[activeVault] || [];
        const allSel = list.length > 0 && list.every((x) => x.selected);
        for (const item of list) item.selected = !allSel;
        rerenderPreserveScroll(false);
      });

      root.querySelector("#btnGrCopySelected")?.addEventListener("click", () => {
        const nums = (_draftRecommendations[activeVault] || []).filter((x) => x.selected).map((x) => x.num);
        if (!nums.length) {
          ctx.showToast?.("선택된 추천 번호가 없습니다.", "warn");
          return;
        }
        copyToClipboard(nums.join(", "), ctx.showToast, `선택 번호 ${nums.length}개`);
      });

      root.querySelector("#btnGrSaveSelected")?.addEventListener("click", () => {
        const list = _draftRecommendations[activeVault] || [];
        const chosen = list.filter((x) => x.selected).map((x) => x.num);
        if (!chosen.length) return;
        const res = Store.addEntriesToRound(st, activeInfo.roundKey, chosen);
        if (res.added.length > 0 && !piggyChecked) {
          st.piggyBankCheckedDate = goldInfo.dateLabel;
          ctx.setPiggyChecked?.(true);
        }
        const addedSet = new Set(res.added);
        _draftRecommendations[activeVault] = list.filter((x) => !addedSet.has(x.num));
        rerenderPreserveScroll(false);
        ctx.showToast?.(`${res.added.length}개 응모 번호 저장 완료`, "success");
      });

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
          ctx.showToast?.(`${res.added.length}개 등록 완료`, "success");
        } else if (res.duplicates.length) {
          ctx.showToast?.("이미 등록된 번호는 재등록할 수 없습니다.", "warn");
        } else if (res.rejectedCapacity.length) {
          ctx.showToast?.("라운드당 최대 15회까지만 등록할 수 있습니다.", "warn");
        }
      };
      root.querySelector("#btnGrAddManual")?.addEventListener("click", addManualFn);
      root.querySelector("#grManualInput")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addManualFn();
        }
      });

      root.querySelectorAll("[data-gr-del-entry]").forEach((btn) => {
        btn.addEventListener("click", () => {
          Store.removeEntryFromRound(st, activeInfo.roundKey, Number(btn.dataset.grDelEntry));
          rerenderPreserveScroll(false);
        });
      });

      root.querySelector("#btnGrCopyAllEntries")?.addEventListener("click", () => {
        copyToClipboard(currentEntries.join(", "), ctx.showToast, `응모 번호 ${currentEntries.length}개`);
      });

      root.querySelector("#btnGrClearRound")?.addEventListener("click", () => {
        if (!confirm(`${activeInfo.roundLabel}에 저장된 내 응모 번호 ${currentEntries.length}개를 모두 비울까요?`)) return;
        Store.clearEntriesForRound(st, activeInfo.roundKey);
        rerenderPreserveScroll(true);
      });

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
          if (pastePreview) pastePreview.textContent = "당첨 번호 목록을 붙여넣으면 분포가 자동 추출됩니다.";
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
        ctx.showToast?.("당첨 데이터 저장 및 모델 보정 완료!", "success");
      });

      root.querySelector("#btnGrRestoreR1")?.addEventListener("click", () => {
        Store.restoreRound1Seed(st);
        _draftRecommendations.gold = [];
        rerenderPreserveScroll(true);
        ctx.showToast?.("황금 1회차 실측 데이터(985개)를 복원했습니다.", "success");
      });

      root.querySelectorAll("[data-gr-inspect-hist]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rec = st.historyRounds.find((r) => r.id === btn.dataset.grInspectHist);
          if (!rec || !rec.rawNumbers?.length) return;
          _ws.numbers = rec.rawNumbers.slice().sort((a, b) => a - b);
          _ws.roundLabel = rec.roundLabel;
          _ws.dateLabel = rec.dateLabel;
          _ws.memo = rec.memo || "";
          _ws.files = [];
          _ws.progressText = `${rec.roundLabel} 저장 이력(${_ws.numbers.length.toLocaleString()}개)을 작업 시트로 불러왔습니다.`;
          _ws.progressPct = 100;
          st.activeSubTab = "worksheet";
          rerenderPreserveScroll(false);
        });
      });

      root.querySelectorAll("[data-gr-del-hist]").forEach((btn) => {
        btn.addEventListener("click", () => {
          Store.deleteHistoryRound(st, btn.dataset.grDelHist);
          _draftRecommendations[activeVault] = [];
          rerenderPreserveScroll(true);
          ctx.showToast?.("라운드 이력을 삭제하고 예측 구간을 재계산했습니다.", "info");
        });
      });
    }

    // ----- OCR Worksheet Sub-Tab Events -----
    if (activeSubTab === "worksheet") {
      const dz = root.querySelector("#grOcrDropzone");
      const fileInput = root.querySelector("#fileGrOcrInput");

      fileInput?.addEventListener("change", (e) => {
        const files = e.target.files;
        if (files && files.length) {
          processUploadedFiles(files, st, () => rerenderPreserveScroll(false));
        }
        e.target.value = "";
      });

      if (dz) {
        dz.addEventListener("dragover", (e) => {
          e.preventDefault();
          dz.classList.add("is-dragover");
        });
        dz.addEventListener("dragleave", () => dz.classList.remove("is-dragover"));
        dz.addEventListener("drop", (e) => {
          e.preventDefault();
          dz.classList.remove("is-dragover");
          if (e.dataTransfer?.files?.length) {
            processUploadedFiles(e.dataTransfer.files, st, () => rerenderPreserveScroll(false));
          }
        });
      }

      // Global Ctrl+V paste handler when Worksheet tab is active
      if (!_pasteListenerBound) {
        _pasteListenerBound = true;
        window.addEventListener("paste", (e) => {
          if (!_activeRoot || !_activeCtx) return;
          if (!document.getElementById("grOcrDropzone")) return;
          const items = e.clipboardData?.items || [];
          const pastedFiles = [];
          for (const it of items) {
            if (it.type && it.type.startsWith("image/")) {
              const f = it.getAsFile();
              if (f) pastedFiles.push(f);
            }
          }
          if (pastedFiles.length) {
            e.preventDefault();
            const curSt = Store.normalizeState(_activeCtx.getState());
            processUploadedFiles(pastedFiles, curSt, () => {
              const prevScroll = _activeRoot.scrollTop;
              _activeCtx.setState(curSt, true);
              mount(_activeRoot, _activeCtx);
              _activeRoot.scrollTop = prevScroll;
            });
          }
        });
      }

      root.querySelector("#btnWsLoadRound1")?.addEventListener("click", () => {
        const seed = global.GoldrichSeedData?.ROUND1_GOLD_RECORD;
        if (!seed) return;
        _ws.numbers = seed.rawNumbers.slice().sort((a, b) => a - b);
        _ws.roundLabel = "황금 1라운드 (실측)";
        _ws.dateLabel = "2026-12-17";
        _ws.memo = seed.memo;
        _ws.files = [{ name: "1회차_캡쳐_15장_통합.png", plateCount: 985, count: 985, status: "done", error: "" }];
        _ws.progressPct = 100;
        _ws.progressText = "1회차 실측 당첨번호 985개를 작업 시트로 불러왔습니다 (최소 2,025 / 중앙 7,993 / 컷 10,326).";
        rerenderPreserveScroll(false);
      });

      root.querySelector("#btnWsClearAll")?.addEventListener("click", () => {
        _ws.numbers = [];
        _ws.files = [];
        _ws.progressText = "";
        _ws.progressPct = 0;
        _ws.searchQuery = "";
        _ws.showAllChips = false;
        rerenderPreserveScroll(false);
      });

      root.querySelector("#btnWsDropOutliers")?.addEventListener("click", () => {
        const outliers = global.GoldrichOcr ? global.GoldrichOcr.detectOutliers(_ws.numbers) : new Set();
        _ws.numbers = _ws.numbers.filter((n) => !outliers.has(n));
        rerenderPreserveScroll(false);
        ctx.showToast?.(`이상치 의심 ${outliers.size}개를 제거했습니다.`, "info");
      });

      root.querySelector("#btnWsCopyList")?.addEventListener("click", () => {
        copyToClipboard(_ws.numbers.join(", "), ctx.showToast, `추출 번호 ${_ws.numbers.length}개`);
      });

      const addWsNumFn = () => {
        const inp = root.querySelector("#wsAddNumInput");
        if (!inp || !inp.value.trim()) return;
        const parsed = Engine.parseWinningNumbersText(inp.value);
        if (!parsed.valid) {
          ctx.showToast?.(parsed.error, "error");
          return;
        }
        const merged = new Set([..._ws.numbers, ...parsed.numbers]);
        const addedCnt = merged.size - _ws.numbers.length;
        _ws.numbers = Array.from(merged).sort((a, b) => a - b);
        inp.value = "";
        rerenderPreserveScroll(false);
        ctx.showToast?.(`작업 시트에 ${addedCnt}개 추가 완료 (총 ${_ws.numbers.length}개)`, "success");
      };
      root.querySelector("#btnWsAddNum")?.addEventListener("click", addWsNumFn);
      root.querySelector("#wsAddNumInput")?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          addWsNumFn();
        }
      });

      root.querySelector("#wsSearchInput")?.addEventListener("input", (e) => {
        _ws.searchQuery = e.target.value;
        const pos = e.target.selectionStart;
        rerenderPreserveScroll(false);
        const nextInp = root.querySelector("#wsSearchInput");
        if (nextInp) {
          nextInp.focus();
          try {
            nextInp.setSelectionRange(pos, pos);
          } catch (_) {}
        }
      });

      root.querySelectorAll("[data-ws-edit]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const oldVal = Number(btn.dataset.wsEdit);
          const rawNew = prompt("인식된 숫자를 수정하세요 (1 ~ 9,999,999):", String(oldVal));
          if (rawNew === null) return;
          const clean = parseInt(String(rawNew).replace(/[^0-9]/g, ""), 10);
          if (!Number.isFinite(clean) || clean < 1 || clean > 9999999) {
            ctx.showToast?.("1 ~ 9,999,999 사이의 숫자를 입력해주세요.", "error");
            return;
          }
          _ws.numbers = Array.from(new Set(_ws.numbers.filter((x) => x !== oldVal).concat([clean]))).sort((a, b) => a - b);
          rerenderPreserveScroll(false);
        });
      });

      root.querySelectorAll("[data-ws-del]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const target = Number(btn.dataset.wsDel);
          _ws.numbers = _ws.numbers.filter((x) => x !== target);
          rerenderPreserveScroll(false);
        });
      });

      root.querySelector("#btnWsShowAll")?.addEventListener("click", () => {
        _ws.showAllChips = true;
        rerenderPreserveScroll(false);
      });
      root.querySelector("#btnWsCollapseChips")?.addEventListener("click", () => {
        _ws.showAllChips = false;
        rerenderPreserveScroll(false);
      });

      root.querySelector("#wsSaveLabel")?.addEventListener("input", (e) => { _ws.roundLabel = e.target.value; });
      root.querySelector("#wsSaveDate")?.addEventListener("input", (e) => { _ws.dateLabel = e.target.value; });
      root.querySelector("#wsSaveMemo")?.addEventListener("input", (e) => { _ws.memo = e.target.value; });

      root.querySelector("#btnWsCommitToModel")?.addEventListener("click", () => {
        if (!_ws.numbers.length) return;
        const sorted = _ws.numbers.slice().sort((a, b) => a - b);
        const labelVal = root.querySelector("#wsSaveLabel")?.value?.trim() || activeInfo.roundLabel;
        const dateVal = root.querySelector("#wsSaveDate")?.value?.trim() || activeInfo.dateLabel;
        const memoVal = root.querySelector("#wsSaveMemo")?.value?.trim() || `캡쳐 OCR 작업 시트 추출 (${sorted.length}개)`;

        const res = Store.upsertHistoryRound(st, {
          vaultType: activeVault,
          roundKey: `${activeVault === "diamond" ? "D" : "G"}-${dateVal}`,
          roundLabel: labelVal,
          dateLabel: dateVal,
          minWin: sorted[0],
          medianWin: Engine.quantile(sorted, 0.5),
          maxWin: sorted[sorted.length - 1],
          rawNumbers: sorted,
          memo: memoVal,
          isSimulation: false,
        });

        if (!res.ok) {
          ctx.showToast?.(res.error, "error");
          return;
        }
        _draftRecommendations[activeVault] = [];
        st.activeSubTab = "dashboard";
        rerenderPreserveScroll(true);
        ctx.showToast?.(
          `${labelVal} (${sorted.length.toLocaleString()}개) 저장 완료! 추천 구간과 당첨 밀도 모델이 즉시 고도화되었습니다.`,
          "success"
        );
      });
    }

    if (typeof ctx.onAfterChange === "function") {
      ctx.onAfterChange(st, model, activeInfo, usedCount);
    }
  }

  global.GoldrichView = {
    mount,
    tickTimers,
  };
})(typeof window !== "undefined" ? window : globalThis);
