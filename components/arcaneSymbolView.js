// =========================================================================
// MapleStory 6 Arcane Symbols Equal Distribution Calculator UI Component
// Depends on: window.ArcaneSymbolCalc
// =========================================================================
(function (global) {
  "use strict";

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderSummaryHtml(calc) {
    const distTitle = calc.isUniformAdded
      ? `심볼당 +${calc.uniformAddedCount.toLocaleString()}개`
      : `총 +${calc.usedCoupons.toLocaleString()}개 분배`;
    const distSub = calc.isUniformAdded
      ? `총 투입 ${calc.usedCoupons.toLocaleString()} / 보유 ${calc.totalCoupons.toLocaleString()}개`
      : `심볼별 +${calc.minAdded.toLocaleString()} ~ +${calc.maxAdded.toLocaleString()}개 균등 상향`;

    const extraPills = [];
    if (calc.remainderCoupons > 0) {
      extraPills.push(
        `<span class="arc-pill warn" title="6종(또는 미달성 심볼)에 동등 분배 후 나누어떨어지지 않는 잔여 교환권입니다">잔여 교환권 ${calc.remainderCoupons.toLocaleString()}개</span>`
      );
    }
    if (calc.overflowCoupons > 0) {
      extraPills.push(
        `<span class="arc-pill overflow" title="6종 모두 Lv.20 만렙 달성 후 남는 초과 교환권입니다">초과(남는) 교환권 ${calc.overflowCoupons.toLocaleString()}개</span>`
      );
    }
    if (calc.remainderCoupons === 0 && calc.overflowCoupons === 0 && calc.totalCoupons > 0) {
      extraPills.push(`<span class="arc-pill exact">✓ 잔여 없이 딱 맞게 분배</span>`);
    }

    const alertsHtml = [];
    if (calc.remainderCoupons > 0) {
      alertsHtml.push(`
        <div class="arc-notice-bar warn">
          <span>⚖️</span>
          <div>
            <strong>균등 분배 잔여 교환권 ${calc.remainderCoupons.toLocaleString()}개:</strong>
            보유 교환권 ${calc.totalCoupons.toLocaleString()}개를 균등 분배하고 남는 <strong>${calc.remainderCoupons.toLocaleString()}개</strong>는 원하는 심볼에 자유롭게 추가 투자하세요.
          </div>
        </div>`);
    }
    if (calc.overflowCoupons > 0) {
      alertsHtml.push(`
        <div class="arc-notice-bar overflow">
          <span>🎉</span>
          <div>
            <strong>만렙 초과(남는) 교환권 ${calc.overflowCoupons.toLocaleString()}개:</strong>
            6종 아케인심볼 모두 <strong>Lv.20 만렙(누적 2,679개)</strong>에 도달하고도 <strong>${calc.overflowCoupons.toLocaleString()}개</strong>가 남습니다. 다른 부캐에 사용하거나 보관하세요.
          </div>
        </div>`);
    }

    return `
      <div class="arc-kpi-grid">
        <div class="arc-kpi-card accent-sky">
          <div class="arc-kpi-label">⚖️ 심볼당 분배 수량</div>
          <div class="arc-kpi-value" id="arcKpiDistVal">${esc(distTitle)}</div>
          <div class="arc-kpi-sub">${esc(distSub)}</div>
          <div class="arc-kpi-pills">${extraPills.join("")}</div>
        </div>

        <div class="arc-kpi-card accent-violet">
          <div class="arc-kpi-label">✨ 아케인포스 (ARC) 상승</div>
          <div class="arc-kpi-value" id="arcKpiArcVal">+${calc.totalArcDelta.toLocaleString()} ARC</div>
          <div class="arc-kpi-sub">${calc.totalStartArc.toLocaleString()} → <strong>${calc.totalEndArc.toLocaleString()} ARC</strong> (최대 1,320)</div>
          <div class="arc-kpi-pills"><span class="arc-pill muted">공식: 심볼당 Lv×10 + 20</span></div>
        </div>

        <div class="arc-kpi-card accent-emerald">
          <div class="arc-kpi-label">📈 예상 ${esc(calc.statMeta.label)} 상승</div>
          <div class="arc-kpi-value" id="arcKpiStatVal">+${calc.totalStatDelta.toLocaleString()}</div>
          <div class="arc-kpi-sub">${calc.totalStartStat.toLocaleString()} → <strong>${calc.totalEndStat.toLocaleString()}</strong></div>
          <div class="arc-kpi-pills"><span class="arc-pill muted">ARC 10당 +${Math.round(calc.statMeta.perArc * 10).toLocaleString()}</span></div>
        </div>

        <div class="arc-kpi-card accent-amber">
          <div class="arc-kpi-label">🏆 만렙 (Lv.20) 현황</div>
          <div class="arc-kpi-value" id="arcKpiMaxVal">${calc.maxedCountAfter} / 6종 만렙</div>
          <div class="arc-kpi-sub">${
            calc.totalRemainingToMaxAfter === 0
              ? "🎉 6종 전체 아케인심볼 만렙 완성!"
              : `전체 만렙까지 잔여 <strong>${calc.totalRemainingToMaxAfter.toLocaleString()}개</strong>`
          }</div>
          <div class="arc-kpi-pills"><span class="arc-pill muted">만렙 누적 2,679 × 6 = 16,074개</span></div>
        </div>
      </div>
      ${alertsHtml.join("")}
    `;
  }

  function renderSymbolCardsHtml(calc) {
    const statShort =
      calc.statMeta.key === "xenon" ? "올스탯" : calc.statMeta.key === "da" ? "HP" : "주스탯";

    return calc.results
      .map((r) => {
        const addedBadge =
          r.added > 0
            ? `<span class="arc-add-badge">+${r.added.toLocaleString()}개</span>`
            : r.end.isMax
            ? `<span class="arc-add-badge is-max">MAX</span>`
            : `<span class="arc-add-badge is-zero">+0개</span>`;

        const lvDeltaBadge =
          r.levelDelta > 0
            ? `<span class="arc-lv-up">▲ +${r.levelDelta} Lv</span>`
            : r.end.isMax
            ? `<span class="arc-lv-up is-max">만렙</span>`
            : `<span class="arc-lv-up is-same">유지</span>`;

        const growthLine = r.end.isMax
          ? `<span><strong>MAX</strong> (누적 2,679 / 2,679)</span><span class="arc-pct-txt">100%</span>`
          : `<span>성장 <strong>${r.end.growth.toLocaleString()}</strong> / ${r.end.nextReq.toLocaleString()}</span><span class="arc-pct-txt">${r.end.pct.toFixed(1)}%</span>`;

        return `
          <article class="arc-sym-card ${r.end.isMax ? "is-maxed" : ""}" style="--arc-color:${r.meta.accent};" data-arc-card="${esc(r.meta.id)}">
            <div class="arc-sym-card-head">
              <div class="arc-sym-emblem">${r.meta.icon}</div>
              <div class="arc-sym-title">
                <div class="arc-sym-name">
                  <span>${esc(r.meta.name)}</span>
                  <span class="arc-req-lv">Lv.${r.meta.reqLv}</span>
                </div>
                <div class="arc-sym-full">${esc(r.meta.fullName)}</div>
              </div>
              ${addedBadge}
            </div>

            <div class="arc-lv-transition">
              <div class="arc-lv-pair">
                <span class="arc-lv-before">Lv.${r.start.level}</span>
                <span class="arc-lv-arrow">→</span>
                <strong class="arc-lv-after">Lv.${r.end.level}</strong>
              </div>
              ${lvDeltaBadge}
            </div>

            <div class="arc-prog-wrap">
              <div class="arc-prog-meta">${growthLine}</div>
              <div class="arc-prog-track">
                <div class="arc-prog-fill" style="width:${r.end.pct}%"></div>
              </div>
            </div>

            <div class="arc-sym-stats-foot">
              <span>ARC <strong>+${r.arcDelta}</strong> <small>(${r.start.arc}→${r.end.arc})</small></span>
              <span>${statShort} <strong>+${r.statDelta.toLocaleString()}</strong></span>
            </div>
            <div class="arc-sym-max-foot">
              ${
                r.end.isMax
                  ? `<span style="color:var(--accent-emerald);">✓ Lv.20 만렙 도달</span>`
                  : `<span>Lv.20까지 잔여 <strong>${r.remainingToMaxAfter.toLocaleString()}개</strong></span>`
              }
              <span>이전 성장 ${r.start.isMax ? "MAX" : `${r.start.growth}/${r.start.nextReq}`}</span>
            </div>
          </article>`;
      })
      .join("");
  }

  function renderExprPreviewHtml(parsed) {
    if (!parsed.valid) {
      return `<span class="arc-expr-err">⚠️ ${esc(parsed.error)}</span>`;
    }
    if (parsed.terms.length === 0) {
      return `<span class="arc-expr-ok">총 <strong>0개</strong> (보유 교환권 수량을 입력하세요)</span>`;
    }
    if (parsed.isMultiTerm) {
      const breakdown = parsed.terms.map((t) => t.raw).join(" + ");
      return `<span class="arc-expr-ok">자동 합산: <code>${esc(breakdown)}</code> = <strong>총 ${parsed.total.toLocaleString()}개</strong></span>`;
    }
    return `<span class="arc-expr-ok">보유 선택 아케인심볼 교환권: <strong>총 ${parsed.total.toLocaleString()}개</strong></span>`;
  }

  function renderIndividualInputsHtml(st, Calc) {
    return `
      <div class="arc-indiv-grid">
        ${Calc.SYMBOLS.map((meta, idx) => {
          const item = st.symbols[idx] || { id: meta.id, level: 10, growth: 0 };
          const req = Calc.getLevelReq(item.level);
          const reqText = item.level >= Calc.MAX_LEVEL ? "MAX" : `다음 ${req}개`;
          return `
            <div class="arc-indiv-item" style="--arc-color:${meta.accent};">
              <div class="arc-indiv-head">
                <strong>${meta.icon} ${esc(meta.name)}</strong>
                <span class="arc-indiv-req" data-arc-req-hint="${esc(meta.id)}">${reqText}</span>
              </div>
              <div class="arc-indiv-fields">
                <label class="arc-mini-field">
                  <span>레벨</span>
                  <input type="number" min="1" max="20" value="${item.level}" data-arc-ind-lv="${esc(meta.id)}" />
                </label>
                <label class="arc-mini-field">
                  <span>성장치</span>
                  <input type="number" min="0" max="2679" value="${item.growth}" data-arc-ind-gr="${esc(meta.id)}" ${item.level >= 20 ? "disabled" : ""} />
                </label>
              </div>
            </div>`;
        }).join("")}
      </div>`;
  }

  function refreshResultsOnly(root, ctx) {
    const Calc = global.ArcaneSymbolCalc;
    const calc = Calc.calculateDistribution(ctx.getState());

    const previewEl = root.querySelector("#arcExprPreview");
    if (previewEl) previewEl.innerHTML = renderExprPreviewHtml(calc.parsed);

    const summaryEl = root.querySelector("#arcSummaryArea");
    if (summaryEl) summaryEl.innerHTML = renderSummaryHtml(calc);

    const gridEl = root.querySelector("#arcResultGrid");
    if (gridEl) gridEl.innerHTML = renderSymbolCardsHtml(calc);

    const bulkHintEl = root.querySelector("#arcBulkNextHint");
    if (bulkHintEl) {
      const lv = calc.state.bulkLevel;
      const req = Calc.getLevelReq(lv);
      const remMax = Calc.MAX_CUMULATIVE - Calc.toCumulative(lv, calc.state.bulkGrowth);
      bulkHintEl.innerHTML =
        lv >= Calc.MAX_LEVEL
          ? `현재 <strong>Lv.20 만렙</strong> 상태입니다 (누적 2,679 / 2,679)`
          : `Lv.${lv} → Lv.${lv + 1} 필요 수량: <strong>${req}개</strong> (L²+11) · 개당 만렙까지 잔여 <strong>${remMax.toLocaleString()}개</strong>`;
    }

    // Update individual req hints
    for (const sym of calc.state.symbols) {
      const hint = root.querySelector(`[data-arc-req-hint="${sym.id}"]`);
      if (hint) {
        const req = Calc.getLevelReq(sym.level);
        hint.textContent = sym.level >= Calc.MAX_LEVEL ? "MAX" : `다음 ${req}개`;
      }
      const grInput = root.querySelector(`[data-arc-ind-gr="${sym.id}"]`);
      if (grInput) {
        grInput.disabled = sym.level >= Calc.MAX_LEVEL;
        if (sym.level >= Calc.MAX_LEVEL && grInput.value !== "0") grInput.value = "0";
      }
    }

    if (typeof ctx.onAfterChange === "function") {
      ctx.onAfterChange(calc);
    }
  }

  function mount(root, ctx) {
    const Calc = global.ArcaneSymbolCalc;
    if (!root || !Calc) return;

    const st = Calc.normalizeState(ctx.getState());
    ctx.setState(st, false);
    const calc = Calc.calculateDistribution(st);
    const okChars = (ctx.getCharacters ? ctx.getCharacters() : []).filter((c) => c && c.ok);
    const charImportOptions = okChars
      .map((c) => {
        const syms = Calc.extractFromNexonCharacter(c);
        if (!syms) return "";
        return `<option value="${esc(c.character_name)}">${esc(c.character_name)} (Lv.${c.profile?.character_level || "?"} 아케인심볼 불러오기)</option>`;
      })
      .filter(Boolean)
      .join("");

    const bulkReq = Calc.getLevelReq(st.bulkLevel);
    const bulkRemMax = Calc.MAX_CUMULATIVE - Calc.toCumulative(st.bulkLevel, st.bulkGrowth);

    root.innerHTML = `
      <div class="arc-shell">
        <!-- Hero Header -->
        <section class="arc-hero">
          <div class="arc-hero-top">
            <div>
              <div class="arc-hero-title">
                <h2>💠 아케인심볼 6종 균등 분배 계산기</h2>
                <span class="winter-season-pill">공식: L² + 11 · 최대 Lv.20 (누적 2,679개)</span>
                <span class="winter-dday-pill">실시간 자동 계산 · 자동 저장</span>
              </div>
              <p class="section-sub" style="margin-top:4px;">여로 · 츄츄 · 레헬른 · 아르카나 · 모라스 · 에스페라 6종 심볼에 선택 아케인심볼 교환권을 동등 분배해 최종 레벨·성장치·ARC·주스탯 상승량을 즉시 계산합니다.</p>
            </div>
            <div class="arc-hero-actions">
              ${
                charImportOptions
                  ? `<select id="arcImportCharSelect" class="select-input" style="max-width:230px;" title="연동된 캐릭터의 현재 인게임 아케인심볼 수치를 불러옵니다">
                      <option value="">캐릭터 심볼 불러오기...</option>
                      ${charImportOptions}
                    </select>`
                  : ""
              }
              <button type="button" class="btn-ghost btn-xs" id="btnArcResetDefault" title="6종 Lv.10 / 성장치 0 / 교환권 2,560개로 복원">↺ 기본값 (Lv.10 · 2,560개)</button>
            </div>
          </div>

          <!-- Top Input Area: 2-Column Panel -->
          <div class="arc-input-grid">
            <!-- Input Card 1: Current 6 Symbols State -->
            <div class="arc-input-card">
              <div class="arc-input-head">
                <div>
                  <h3>1. 현재 아케인심볼 상태 (6종)</h3>
                  <span class="section-sub">일괄 입력 또는 심볼별 개별 레벨·성장치 설정</span>
                </div>
                <div class="arc-mode-toggle" role="tablist" aria-label="입력 모드 전환">
                  <button type="button" class="arc-mode-btn ${st.mode === "bulk" ? "active" : ""}" data-arc-mode="bulk">일괄 입력</button>
                  <button type="button" class="arc-mode-btn ${st.mode === "individual" ? "active" : ""}" data-arc-mode="individual">개별 입력</button>
                </div>
              </div>

              ${
                st.mode === "bulk"
                  ? `
                    <div class="arc-bulk-body">
                      <div class="arc-bulk-fields">
                        <label class="arc-field">
                          <span class="arc-field-label">현재 심볼 레벨 (6종 동일)</span>
                          <div class="arc-num-row">
                            <input type="number" id="arcBulkLevel" class="arc-input" min="1" max="20" value="${st.bulkLevel}" />
                            <span class="arc-unit">Lv (1~20)</span>
                          </div>
                        </label>
                        <label class="arc-field">
                          <span class="arc-field-label">현재 성장치 (6종 동일)</span>
                          <div class="arc-num-row">
                            <input type="number" id="arcBulkGrowth" class="arc-input" min="0" max="2679" value="${st.bulkGrowth}" ${st.bulkLevel >= 20 ? "disabled" : ""} />
                            <span class="arc-unit">개</span>
                          </div>
                        </label>
                      </div>
                      <div class="arc-quick-row">
                        <span class="section-sub">빠른 레벨:</span>
                        ${[1, 5, 10, 15, 18, 20]
                          .map(
                            (lv) =>
                              `<button type="button" class="winter-step-btn ${st.bulkLevel === lv ? "" : "muted"}" data-arc-quick-lv="${lv}">Lv.${lv}</button>`
                          )
                          .join("")}
                      </div>
                      <div class="arc-hint-line" id="arcBulkNextHint">
                        ${
                          st.bulkLevel >= Calc.MAX_LEVEL
                            ? `현재 <strong>Lv.20 만렙</strong> 상태입니다 (누적 2,679 / 2,679)`
                            : `Lv.${st.bulkLevel} → Lv.${st.bulkLevel + 1} 필요 수량: <strong>${bulkReq}개</strong> (L²+11) · 개당 만렙까지 잔여 <strong>${bulkRemMax.toLocaleString()}개</strong>`
                        }
                      </div>
                    </div>`
                  : `
                    <div class="arc-indiv-wrap">
                      ${renderIndividualInputsHtml(st, Calc)}
                      <div style="display:flex;justify-content:flex-end;margin-top:8px;">
                        <button type="button" class="btn-ghost btn-xs" id="btnArcSyncBulkToInd">일괄값(Lv.${st.bulkLevel} · ${st.bulkGrowth})으로 6종 통일</button>
                      </div>
                    </div>`
              }
            </div>

            <!-- Input Card 2: Selective Arcane Symbol Coupons -->
            <div class="arc-input-card">
              <div class="arc-input-head">
                <div>
                  <h3>2. 보유 선택 아케인심볼 교환권 수량</h3>
                  <span class="section-sub">단일 숫자 또는 묶음 합산 식(예: <code>20 + 20 + 20 + 2500</code>) 입력 가능</span>
                </div>
                <select id="arcStatTypeSelect" class="select-input" style="font-size:12px;padding:5px 9px;" title="직업별 주스탯 환산 기준 선택">
                  <option value="normal" ${st.statType === "normal" ? "selected" : ""}>일반 직업 (주스탯)</option>
                  <option value="xenon" ${st.statType === "xenon" ? "selected" : ""}>제논 (올스탯)</option>
                  <option value="da" ${st.statType === "da" ? "selected" : ""}>데몬어벤져 (최대 HP)</option>
                </select>
              </div>

              <div class="arc-coupon-body">
                <input
                  type="text"
                  id="arcCouponExprInput"
                  class="arc-input arc-expr-input"
                  value="${esc(st.couponExpr)}"
                  placeholder="예: 2560 또는 20 + 20 + 20 + 2500"
                  autocomplete="off"
                  spellcheck="false"
                />
                <div class="arc-expr-preview" id="arcExprPreview">
                  ${renderExprPreviewHtml(calc.parsed)}
                </div>
                <div class="arc-quick-row">
                  <span class="section-sub">묶음 추가:</span>
                  <button type="button" class="winter-step-btn" data-arc-add-bundle="20">+20</button>
                  <button type="button" class="winter-step-btn" data-arc-add-bundle="50">+50</button>
                  <button type="button" class="winter-step-btn" data-arc-add-bundle="100">+100</button>
                  <button type="button" class="winter-step-btn" data-arc-add-bundle="500">+500</button>
                  <button type="button" class="winter-step-btn" data-arc-add-bundle="1000">+1,000</button>
                  <button type="button" class="winter-step-btn muted" id="btnArcSampleBundle">예시(20+20+20+2500)</button>
                  <button type="button" class="winter-step-btn muted" id="btnArcClearCoupon">비우기</button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- Summary Dashboard Banner -->
        <section id="arcSummaryArea">
          ${renderSummaryHtml(calc)}
        </section>

        <!-- 2x3 Symbol Equipment Grid -->
        <section class="winter-section-panel">
          <div class="winter-panel-head">
            <h3>🛡️ 분배 후 예상 아케인심볼 장비창 (2×3)</h3>
            <span class="section-sub">인게임 심볼 장비창 순서 · 레벨 상승 및 다음 레벨 성장치 프로그레스</span>
          </div>
          <div class="winter-panel-body">
            <div class="arc-sym-grid" id="arcResultGrid">
              ${renderSymbolCardsHtml(calc)}
            </div>
          </div>
        </section>
      </div>
    `;

    // ----- Bind Events -----

    // Mode switch (bulk <-> individual)
    root.querySelectorAll("[data-arc-mode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextMode = btn.dataset.arcMode === "individual" ? "individual" : "bulk";
        const cur = Calc.normalizeState(ctx.getState());
        if (cur.mode === nextMode) return;
        // When switching from bulk -> individual, seed symbols if all identical or keep existing
        if (nextMode === "individual" && cur.mode === "bulk") {
          const allSameAsPrev = cur.symbols.every(
            (s) => s.level === cur.symbols[0].level && s.growth === cur.symbols[0].growth
          );
          if (allSameAsPrev) {
            cur.symbols = Calc.SYMBOLS.map((m) => ({
              id: m.id,
              level: cur.bulkLevel,
              growth: cur.bulkGrowth,
            }));
          }
        }
        cur.mode = nextMode;
        ctx.setState(cur, true);
        mount(root, ctx);
      });
    });

    // Bulk level & growth inputs (real-time)
    const bulkLvInput = root.querySelector("#arcBulkLevel");
    const bulkGrInput = root.querySelector("#arcBulkGrowth");
    if (bulkLvInput) {
      bulkLvInput.addEventListener("input", () => {
        const cur = Calc.normalizeState(ctx.getState());
        const rawVal = bulkLvInput.value;
        if (rawVal === "") return;
        cur.bulkLevel = Calc.clampLevel(rawVal);
        if (cur.bulkLevel >= Calc.MAX_LEVEL) {
          cur.bulkGrowth = 0;
          if (bulkGrInput) {
            bulkGrInput.value = "0";
            bulkGrInput.disabled = true;
          }
        } else if (bulkGrInput) {
          bulkGrInput.disabled = false;
          cur.bulkGrowth = Calc.clampGrowth(bulkGrInput.value, cur.bulkLevel);
        }
        ctx.setState(cur, true);
        refreshResultsOnly(root, ctx);
      });
    }
    if (bulkGrInput) {
      bulkGrInput.addEventListener("input", () => {
        const cur = Calc.normalizeState(ctx.getState());
        const rawVal = bulkGrInput.value;
        cur.bulkGrowth = rawVal === "" ? 0 : Calc.clampGrowth(rawVal, cur.bulkLevel);
        ctx.setState(cur, true);
        refreshResultsOnly(root, ctx);
      });
    }

    // Quick bulk level buttons
    root.querySelectorAll("[data-arc-quick-lv]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lv = Calc.clampLevel(btn.dataset.arcQuickLv);
        const cur = Calc.normalizeState(ctx.getState());
        cur.bulkLevel = lv;
        cur.bulkGrowth = 0;
        ctx.setState(cur, true);
        mount(root, ctx);
      });
    });

    // Individual symbol level & growth inputs (real-time)
    root.querySelectorAll("[data-arc-ind-lv]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const id = inp.dataset.arcIndLv;
        if (inp.value === "") return;
        const cur = Calc.normalizeState(ctx.getState());
        const target = cur.symbols.find((s) => s.id === id);
        if (!target) return;
        target.level = Calc.clampLevel(inp.value);
        if (target.level >= Calc.MAX_LEVEL) target.growth = 0;
        else target.growth = Calc.clampGrowth(target.growth, target.level);
        ctx.setState(cur, true);
        refreshResultsOnly(root, ctx);
      });
    });

    root.querySelectorAll("[data-arc-ind-gr]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const id = inp.dataset.arcIndGr;
        const cur = Calc.normalizeState(ctx.getState());
        const target = cur.symbols.find((s) => s.id === id);
        if (!target) return;
        target.growth = inp.value === "" ? 0 : Calc.clampGrowth(inp.value, target.level);
        ctx.setState(cur, true);
        refreshResultsOnly(root, ctx);
      });
    });

    // Sync bulk -> all 6 individual symbols
    root.querySelector("#btnArcSyncBulkToInd")?.addEventListener("click", () => {
      const cur = Calc.normalizeState(ctx.getState());
      cur.symbols = Calc.SYMBOLS.map((m) => ({
        id: m.id,
        level: cur.bulkLevel,
        growth: cur.bulkGrowth,
      }));
      ctx.setState(cur, true);
      mount(root, ctx);
    });

    // Coupon expression input (real-time, preserves caret)
    const couponInput = root.querySelector("#arcCouponExprInput");
    if (couponInput) {
      couponInput.addEventListener("input", () => {
        const cur = Calc.normalizeState(ctx.getState());
        cur.couponExpr = couponInput.value;
        ctx.setState(cur, true);
        refreshResultsOnly(root, ctx);
      });
    }

    // Quick bundle append buttons
    root.querySelectorAll("[data-arc-add-bundle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const addVal = btn.dataset.arcAddBundle;
        const cur = Calc.normalizeState(ctx.getState());
        const trimmed = String(cur.couponExpr || "").trim();
        cur.couponExpr = !trimmed || trimmed === "0" ? addVal : `${trimmed} + ${addVal}`;
        ctx.setState(cur, true);
        if (couponInput) couponInput.value = cur.couponExpr;
        refreshResultsOnly(root, ctx);
      });
    });

    root.querySelector("#btnArcSampleBundle")?.addEventListener("click", () => {
      const cur = Calc.normalizeState(ctx.getState());
      cur.couponExpr = "20 + 20 + 20 + 2500";
      ctx.setState(cur, true);
      if (couponInput) couponInput.value = cur.couponExpr;
      refreshResultsOnly(root, ctx);
    });

    root.querySelector("#btnArcClearCoupon")?.addEventListener("click", () => {
      const cur = Calc.normalizeState(ctx.getState());
      cur.couponExpr = "0";
      ctx.setState(cur, true);
      if (couponInput) couponInput.value = "0";
      refreshResultsOnly(root, ctx);
    });

    // Stat type selector
    root.querySelector("#arcStatTypeSelect")?.addEventListener("change", (e) => {
      const cur = Calc.normalizeState(ctx.getState());
      cur.statType = e.target.value;
      ctx.setState(cur, true);
      refreshResultsOnly(root, ctx);
    });

    // Character import from Nexon API dashboard
    root.querySelector("#arcImportCharSelect")?.addEventListener("change", (e) => {
      const charName = e.target.value;
      if (!charName) return;
      const charObj = okChars.find((c) => c.character_name === charName);
      const syms = Calc.extractFromNexonCharacter(charObj);
      if (!syms) return;
      const cur = Calc.normalizeState(ctx.getState());
      cur.mode = "individual";
      cur.symbols = syms;
      ctx.setState(cur, true);
      mount(root, ctx);
      if (typeof ctx.showToast === "function") {
        ctx.showToast(`${charName}의 현재 아케인심볼 6종 정보를 불러왔습니다.`, "success");
      }
    });

    // Reset to default (Lv.10 / growth 0 / 2560 coupons)
    root.querySelector("#btnArcResetDefault")?.addEventListener("click", () => {
      const def = Calc.createDefaultState();
      ctx.setState(def, true);
      mount(root, ctx);
      if (typeof ctx.showToast === "function") {
        ctx.showToast("기본값(6종 Lv.10, 교환권 2,560개)으로 복원했습니다.", "info");
      }
    });

    if (typeof ctx.onAfterChange === "function") {
      ctx.onAfterChange(calc);
    }
  }

  global.ArcaneSymbolView = {
    mount,
    refreshResultsOnly,
  };
})(typeof window !== "undefined" ? window : globalThis);
