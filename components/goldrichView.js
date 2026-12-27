/**
 * components/goldrichView.js
 * 골드리치 비밀금고 — 스마트 랜덤 번호 뽑기 (메인 1개 + 부가 5개)
 *
 * - 새로고침할 때마다 메모리에서 새 랜덤 번호(1 + 5개)를 자동 생성 (localStorage 고정 저장 없음)
 * - 실전 당첨 밀집 구간(황금 1~1,000등 / 다이아 1~23등) 기반 + 사람 선호 패턴(연속·반복·끝자리 0·대칭·밈) 회피
 */
(function (global) {
  "use strict";

  const VAULT_CONFIG = {
    gold: {
      id: "gold",
      label: "황금 금고",
      sub: "일간 · 1~1,000등",
      icon: "🪙",
      main: {
        zone: "핵심 고확률 구간",
        min: 9400,
        max: 13600,
      },
      extras: [
        { zone: "저구간 노림수", min: 7200, max: 9199 },
        { zone: "핵심 하단", min: 9200, max: 10799 },
        { zone: "핵심 중단", min: 10800, max: 12499 },
        { zone: "핵심 상단", min: 12500, max: 14499 },
        { zone: "고구간 보험", min: 14500, max: 17999 },
      ],
      minGapFromMain: 180,
    },
    diamond: {
      id: "diamond",
      label: "다이아 금고",
      sub: "주간 · 1~23등",
      icon: "💎",
      main: {
        zone: "핵심 고확률 구간",
        min: 42000,
        max: 68000,
      },
      extras: [
        { zone: "저구간 노림수", min: 26000, max: 39999 },
        { zone: "핵심 하단", min: 40000, max: 52999 },
        { zone: "핵심 중단", min: 53000, max: 66999 },
        { zone: "핵심 상단", min: 67000, max: 82999 },
        { zone: "고구간 보험", min: 83000, max: 106000 },
      ],
      minGapFromMain: 900,
    },
  };

  // 페이지 로드마다 초기화되는 메모리 전용 상태 (새로고침 시 매번 새 번호 생성)
  let _activeVault = "gold";
  const _sessionPicks = {
    gold: null,
    diamond: null,
  };

  function randomInt(min, max) {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    const span = hi - lo + 1;
    if (span <= 1) return lo;
    if (global.crypto && typeof global.crypto.getRandomValues === "function") {
      const buf = new Uint32Array(1);
      const limit = Math.floor(0x100000000 / span) * span;
      let r = 0;
      do {
        global.crypto.getRandomValues(buf);
        r = buf[0];
      } while (r >= limit);
      return lo + (r % span);
    }
    return lo + Math.floor(Math.random() * span);
  }

  function hasCrowdBias(n) {
    // 1) 끝자리 0 / 50·100 배수 회피 (사람들이 가장 많이 누르는 깔끔한 끝자리)
    if (n % 10 === 0 || n % 25 === 0) return true;

    const s = String(n);

    // 2) 같은 숫자 3연속 (예: 111, 777, 999)
    if (/(\d)\1\1/.test(s)) return true;

    // 3) 3연속 오름/내림 숫자 (예: 123, 456, 321, 987)
    for (let i = 0; i <= s.length - 3; i++) {
      const a = s.charCodeAt(i);
      const b = s.charCodeAt(i + 1);
      const c = s.charCodeAt(i + 2);
      if ((b === a + 1 && c === b + 1) || (b === a - 1 && c === b - 1)) {
        return true;
      }
    }

    // 4) 좌우 대칭(팰린드롬, 예: 9889, 12321)
    if (s.length >= 4 && s === s.split("").reverse().join("")) return true;

    // 5) 2자리 반복 패턴 (예: 1212, 4545, 7878)
    if (/(\d\d)\1/.test(s)) return true;

    // 6) 날짜/연도·유명 숫자 패턴 포함 (1004, 8282, 6969, 486, 2025, 2026 등)
    if (/(1004|8282|6969|7979|2025|2026|2027|1234|4321)/.test(s)) return true;

    return false;
  }

  function drawSmartNumber(min, max, usedSet, avoidCenter, minGap) {
    for (let attempt = 0; attempt < 240; attempt++) {
      const candidate = randomInt(min, max);
      if (usedSet.has(candidate)) continue;
      if (avoidCenter != null && Math.abs(candidate - avoidCenter) < minGap) continue;
      if (attempt < 180 && hasCrowdBias(candidate)) continue;
      return candidate;
    }
    // Fallback (항상 범위 내 고유 숫자 보장)
    let fallback = randomInt(min, max);
    while (usedSet.has(fallback)) {
      fallback = fallback >= max ? min : fallback + 1;
    }
    return fallback;
  }

  function generateSet(vaultKey) {
    const cfg = VAULT_CONFIG[vaultKey] || VAULT_CONFIG.gold;
    const used = new Set();

    const mainNum = drawSmartNumber(cfg.main.min, cfg.main.max, used, null, 0);
    used.add(mainNum);

    const extras = cfg.extras.map((band) => {
      const num = drawSmartNumber(band.min, band.max, used, mainNum, cfg.minGapFromMain);
      used.add(num);
      return {
        zone: band.zone,
        rangeLabel: `${band.min.toLocaleString()}~${band.max.toLocaleString()}`,
        number: num,
      };
    });

    extras.sort((a, b) => a.number - b.number);

    return {
      vault: cfg.id,
      main: {
        zone: cfg.main.zone,
        rangeLabel: `${cfg.main.min.toLocaleString()}~${cfg.main.max.toLocaleString()}`,
        number: mainNum,
      },
      extras,
    };
  }

  function getOrCreateSet(vaultKey) {
    const key = VAULT_CONFIG[vaultKey] ? vaultKey : "gold";
    if (!_sessionPicks[key]) {
      _sessionPicks[key] = generateSet(key);
    }
    return _sessionPicks[key];
  }

  function copyText(text, showToast, toastMsg) {
    const str = String(text);
    const done = () => {
      if (typeof showToast === "function") showToast(toastMsg, "success");
    };
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      navigator.clipboard.writeText(str).then(done).catch(() => {
        fallbackCopy(str);
        done();
      });
    } else {
      fallbackCopy(str);
      done();
    }
  }

  function fallbackCopy(str) {
    const ta = document.createElement("textarea");
    ta.value = str;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
    } catch (_) {}
    ta.remove();
  }

  function flashCopied(el) {
    if (!el) return;
    el.classList.add("is-copied");
    const hint = el.querySelector("[data-copy-hint]");
    if (hint) {
      const prev = hint.dataset.origText || hint.textContent;
      hint.dataset.origText = prev;
      hint.textContent = "복사됨 ✓";
      clearTimeout(el._copyTimer);
      el._copyTimer = setTimeout(() => {
        el.classList.remove("is-copied");
        hint.textContent = prev;
      }, 1100);
    }
  }

  function mount(rootEl, opts) {
    if (!rootEl) return;
    const showToast = opts && typeof opts.showToast === "function" ? opts.showToast : null;

    function render() {
      const cfg = VAULT_CONFIG[_activeVault] || VAULT_CONFIG.gold;
      const picks = getOrCreateSet(_activeVault);
      const isDiamond = cfg.id === "diamond";

      rootEl.innerHTML = `
        <div class="gr-simple-shell ${isDiamond ? "is-diamond" : ""}">
          <div class="gr-simple-topbar">
            <div class="gr-simple-tabs" role="tablist" aria-label="금고 선택">
              <button type="button" class="gr-simple-tab ${!isDiamond ? "active gold" : ""}" data-gr-vault="gold">
                <span class="gr-st-icon">🪙</span>
                <span class="gr-st-text">
                  <strong>황금 금고</strong>
                  <small>일간 · 1~1,000등</small>
                </span>
              </button>
              <button type="button" class="gr-simple-tab ${isDiamond ? "active diamond" : ""}" data-gr-vault="diamond">
                <span class="gr-st-icon">💎</span>
                <span class="gr-st-text">
                  <strong>다이아 금고</strong>
                  <small>주간 · 1~23등</small>
                </span>
              </button>
            </div>
            <div class="gr-simple-actions">
              <button type="button" class="gr-btn-reroll" id="grRerollBtn">
                <span>🎲</span>
                <span>다시 뽑기</span>
              </button>
              <button type="button" class="gr-btn-copy-all" id="grCopyAllBtn">
                <span>📋</span>
                <span>6개 전체 복사</span>
              </button>
            </div>
          </div>

          <section class="gr-main-card" data-gr-copy="${picks.main.number}" title="클릭하면 콤마 없이 숫자가 복사됩니다">
            <div class="gr-main-left">
              <div class="gr-main-badges">
                <span class="gr-badge-main">🎯 메인 추천 1개</span>
                <span class="gr-badge-zone">${picks.main.zone}</span>
                <span class="gr-badge-range">${picks.main.rangeLabel}</span>
              </div>
              <div class="gr-main-number" id="grMainNumber">${picks.main.number.toLocaleString()}</div>
            </div>
            <div class="gr-main-right">
              <span class="gr-copy-pill" data-copy-hint>클릭해서 복사</span>
            </div>
          </section>

          <section class="gr-extras-section">
            <div class="gr-extras-head">
              <div class="gr-extras-title">
                <span>✨ 부가 추천 번호 <strong>5개</strong></span>
                <span class="gr-extras-sub">저구간~고구간 분산 배치</span>
              </div>
            </div>
            <div class="gr-extras-grid">
              ${picks.extras
                .map(
                  (item, idx) => `
                <button type="button" class="gr-extra-card" data-gr-copy="${item.number}" title="클릭해서 복사">
                  <div class="gr-extra-top">
                    <span class="gr-extra-idx">#${idx + 1}</span>
                    <span class="gr-extra-zone">${item.zone}</span>
                  </div>
                  <div class="gr-extra-number">${item.number.toLocaleString()}</div>
                  <div class="gr-extra-foot">
                    <span class="gr-extra-range">${item.rangeLabel}</span>
                    <span class="gr-extra-copy" data-copy-hint>복사</span>
                  </div>
                </button>`
                )
                .join("")}
            </div>
          </section>

          <div class="gr-simple-note">
            🔄 새로고침하거나 <strong>다시 뽑기</strong>를 누를 때마다 당첨 가능성이 높은 구간에서 중복 선호 패턴(끝자리 0·연속·반복 숫자 등)을 피한 새 번호 <strong>1 + 5개</strong>가 자동 생성됩니다.
          </div>
        </div>
      `;

      // 금고 탭 전환
      rootEl.querySelectorAll("[data-gr-vault]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const next = btn.getAttribute("data-gr-vault");
          if (next && next !== _activeVault) {
            _activeVault = next;
            render();
          }
        });
      });

      // 다시 뽑기
      const rerollBtn = rootEl.querySelector("#grRerollBtn");
      if (rerollBtn) {
        rerollBtn.addEventListener("click", () => {
          _sessionPicks[_activeVault] = generateSet(_activeVault);
          render();
          if (showToast) showToast(`${cfg.label} 새 추천 번호 1+5개를 뽑았습니다.`, "info");
        });
      }

      // 6개 전체 복사
      const copyAllBtn = rootEl.querySelector("#grCopyAllBtn");
      if (copyAllBtn) {
        copyAllBtn.addEventListener("click", () => {
          const allNums = [picks.main.number, ...picks.extras.map((e) => e.number)];
          copyText(
            allNums.join("\n"),
            showToast,
            `${cfg.label} 6개 번호를 복사했습니다. (메인 ${picks.main.number.toLocaleString()} 포함)`
          );
        });
      }

      // 개별 카드 클릭 복사 (콤마 없는 순수 정수)
      rootEl.querySelectorAll("[data-gr-copy]").forEach((card) => {
        card.addEventListener("click", () => {
          const raw = card.getAttribute("data-gr-copy");
          if (!raw) return;
          flashCopied(card);
          copyText(raw, showToast, `번호 ${Number(raw).toLocaleString()} 복사 완료 (인게임 바로 붙여넣기 가능)`);
        });
      });
    }

    render();
  }

  global.GoldrichView = {
    mount,
    generateSet,
    tickTimers: function () {},
  };
})(typeof window !== "undefined" ? window : globalThis);
