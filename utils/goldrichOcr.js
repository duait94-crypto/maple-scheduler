// =========================================================================
// MapleStory 'Goldrich Secret Vault' Screenshot Plate Detector & Batch OCR
// Supports single result screenshots & multi-grid stitched composite images
// =========================================================================
(function (global) {
  "use strict";

  const MIN_NUM = 1;
  const MAX_NUM = 9999999;

  function loadImageFromFileOrBlob(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("이미지를 불러오지 못했습니다."));
      };
      img.src = url;
    });
  }

  /**
   * Detects golden (Gold Vault) or icy-blue (Diamond Vault) number plates
   * via fast 4-connected component labeling.
   * Explicitly bridges the bright diagonal gloss stripe (e.g. RGB 255,249,206)
   * while rejecting white stitch lines (R-B < 24) and brick-red background (G < 145).
   */
  function detectVaultPlates(canvas, vaultHint) {
    const W = canvas.width;
    const H = canvas.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    const imgData = ctx.getImageData(0, 0, W, H);
    const data = imgData.data;

    const mask = new Uint8Array(W * H);
    let goldPx = 0;
    let diaPx = 0;

    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];

      // Gold plate yellow + bright diagonal gloss stripe (excludes white lines & red BG)
      const isGold =
        r >= 185 &&
        g >= 145 &&
        b <= 225 &&
        r - b >= 24 &&
        g - b >= 18 &&
        r - g <= 75;

      // Diamond plate icy cyan/blue pixels
      const isDia = b >= 175 && g >= 165 && r <= 230 && b - r >= 18;

      if (isGold) {
        mask[p] = 1;
        goldPx++;
      } else if (isDia && vaultHint === "diamond") {
        mask[p] = 1;
        diaPx++;
      } else if (isDia && vaultHint !== "gold") {
        mask[p] = 2;
        diaPx++;
      }
    }

    const targetCode =
      vaultHint === "diamond" && diaPx > goldPx * 0.4
        ? 1
        : vaultHint === "gold"
        ? 1
        : diaPx > goldPx * 1.4
        ? 2
        : 1;

    const visited = new Uint8Array(W * H);
    const queue = new Int32Array(W * H);
    const rawBoxes = [];

    for (let y = 0; y < H; y++) {
      const rowOff = y * W;
      for (let x = 0; x < W; x++) {
        const startIdx = rowOff + x;
        if (mask[startIdx] !== targetCode || visited[startIdx]) continue;

        let head = 0;
        let tail = 0;
        queue[tail++] = startIdx;
        visited[startIdx] = 1;

        let minX = x;
        let maxX = x;
        let minY = y;
        let maxY = y;
        let area = 0;

        while (head < tail) {
          const idx = queue[head++];
          const cy = (idx / W) | 0;
          const cx = idx - cy * W;
          area++;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          if (cx > 0) {
            const n = idx - 1;
            if (!visited[n] && mask[n] === targetCode) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cx + 1 < W) {
            const n = idx + 1;
            if (!visited[n] && mask[n] === targetCode) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cy > 0) {
            const n = idx - W;
            if (!visited[n] && mask[n] === targetCode) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
          if (cy + 1 < H) {
            const n = idx + W;
            if (!visited[n] && mask[n] === targetCode) {
              visited[n] = 1;
              queue[tail++] = n;
            }
          }
        }

        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const aspect = bw / Math.max(1, bh);
        const fillRatio = area / Math.max(1, bw * bh);

        if (bw >= 28 && bh >= 9 && aspect >= 1.8 && aspect <= 5.5 && fillRatio >= 0.4) {
          rawBoxes.push({ x: minX, y: minY, w: bw, h: bh, area });
        }
      }
    }

    if (rawBoxes.length === 0) return [];

    // Filter stray shapes using median plate geometry
    const sortedW = rawBoxes.map((b) => b.w).sort((a, b) => a - b);
    const sortedH = rawBoxes.map((b) => b.h).sort((a, b) => a - b);
    const medW = sortedW[(sortedW.length / 2) | 0];
    const medH = sortedH[(sortedH.length / 2) | 0];

    const filtered = rawBoxes.filter(
      (b) => b.w >= medW * 0.7 && b.w <= medW * 1.35 && b.h >= medH * 0.65 && b.h <= medH * 1.38
    );

    const rowTol = Math.max(6, medH * 0.65);
    filtered.sort((a, b) => {
      if (Math.abs(a.y - b.y) > rowTol) return a.y - b.y;
      return a.x - b.x;
    });

    return filtered;
  }

  /**
   * Renders a single plate interior into a clean upscaled black-on-white canvas.
   * Uses adaptive luminance thresholding (captures dark brown/amber digits like RGB 70,55,0
   * on bright yellow RGB 255,231,67 while rejecting red cursor arrows where R-G >= 65).
   */
  function renderCleanPlateCrop(srcCanvas, box, scale) {
    const padX = Math.max(3, Math.round(box.w * 0.12));
    const padY = Math.max(2, Math.round(box.h * 0.14));
    const sx = box.x + padX;
    const sy = box.y + padY;
    const sw = Math.max(8, box.w - padX * 2);
    const sh = Math.max(6, box.h - padY * 2);

    const upW = Math.round(sw * scale);
    const upH = Math.round(sh * scale);
    const c = document.createElement("canvas");
    c.width = upW;
    c.height = upH;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, upW, upH);

    const imgData = ctx.getImageData(0, 0, upW, upH);
    const d = imgData.data;

    // Measure 85th-percentile background luminance inside this plate
    const lums = new Uint8Array(upW * upH);
    const hist = new Int32Array(256);
    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      lums[p] = lum;
      hist[lum]++;
    }
    const target85 = Math.floor(lums.length * 0.85);
    let acc = 0;
    let bgLum = 225;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= target85) {
        bgLum = v;
        break;
      }
    }

    // Adaptive ink threshold (~65 lum below plate yellow, clamped 135..175)
    const inkThresh = Math.max(135, Math.min(175, bgLum - 62));

    for (let i = 0, p = 0; i < d.length; i += 4, p++) {
      const r = d[i];
      const g = d[i + 1];
      const lum = lums[p];
      // Dark digit ink (black or dark brown/amber on yellow) — reject bright red cursor arrows (r - g >= 68)
      const isInk = lum < inkThresh && r - g < 68;
      const out = isInk ? 0 : 255;
      d[i] = out;
      d[i + 1] = out;
      d[i + 2] = out;
      d[i + 3] = 255;
    }
    ctx.putImageData(imgData, 0, 0);
    return c;
  }

  /**
   * Packs a batch of clean plate canvases vertically (1 plate per line) with generous whitespace.
   */
  function packVerticalStrip(plateCanvases) {
    const padX = 36;
    const padY = 24;
    const rowGap = 24;
    const maxW = Math.max(...plateCanvases.map((c) => c.width));
    const totalH =
      padY * 2 +
      plateCanvases.reduce((s, c) => s + c.height, 0) +
      Math.max(0, plateCanvases.length - 1) * rowGap;

    const sheet = document.createElement("canvas");
    sheet.width = maxW + padX * 2;
    sheet.height = totalH;
    const ctx = sheet.getContext("2d");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, sheet.width, sheet.height);

    let y = padY;
    for (const pc of plateCanvases) {
      const x = padX + Math.floor((maxW - pc.width) / 2);
      ctx.drawImage(pc, x, y);
      y += pc.height + rowGap;
    }
    return sheet;
  }

  function parseDigitsLine(rawLine) {
    const digits = String(rawLine || "").replace(/[^0-9]/g, "");
    if (!digits) return null;
    const val = parseInt(digits, 10);
    if (!Number.isFinite(val) || val < MIN_NUM || val > MAX_NUM) return null;
    return val;
  }

  async function recognizeScreenshot(file, options) {
    const opts = options || {};
    const getWorkerFn = opts.getWorkerFn;
    const vaultHint = opts.vaultHint || "gold";
    const onProgress = typeof opts.onProgress === "function" ? opts.onProgress : () => {};

    if (typeof getWorkerFn !== "function") {
      throw new Error("OCR 워커(getTesseractWorker)를 찾을 수 없습니다.");
    }

    const img = await loadImageFromFileOrBlob(file);
    const srcCanvas = document.createElement("canvas");
    srcCanvas.width = img.naturalWidth || img.width;
    srcCanvas.height = img.naturalHeight || img.height;
    const sctx = srcCanvas.getContext("2d", { willReadFrequently: true });
    sctx.drawImage(img, 0, 0);

    const boxes = detectVaultPlates(srcCanvas, vaultHint);
    const worker = await getWorkerFn("eng");

    if (boxes.length === 0) {
      onProgress({ phase: "fallback", done: 0, total: 1 });
      await worker.setParameters({
        tessedit_char_whitelist: "0123456789 \n",
        tessedit_pageseg_mode: "6",
      });
      const res = await worker.recognize(srcCanvas);
      const matches = (res?.data?.text || "").match(/\d+/g) || [];
      const nums = Array.from(
        new Set(matches.map((s) => parseInt(s, 10)).filter((n) => n >= MIN_NUM && n <= MAX_NUM))
      ).sort((a, b) => a - b);
      onProgress({ phase: "done", done: 1, total: 1 });
      return {
        fileName: file.name || "capture.png",
        plateCount: 0,
        numbers: nums,
        method: "fallback-full",
      };
    }

    const medH = boxes.map((b) => b.h).sort((a, b) => a - b)[(boxes.length / 2) | 0];
    const scale = Math.max(3.0, Math.min(4.8, 56 / Math.max(10, medH)));
    const cleanCrops = boxes.map((box) => renderCleanPlateCrop(srcCanvas, box, scale));

    const BATCH_SIZE = 15;
    const extracted = [];
    const totalBatches = Math.ceil(cleanCrops.length / BATCH_SIZE);

    await worker.setParameters({
      tessedit_char_whitelist: "0123456789",
      tessedit_pageseg_mode: "6",
    });

    for (let b = 0; b < totalBatches; b++) {
      const start = b * BATCH_SIZE;
      const slice = cleanCrops.slice(start, start + BATCH_SIZE);
      onProgress({ phase: "ocr", done: start, total: cleanCrops.length });

      const strip = packVerticalStrip(slice);
      const res = await worker.recognize(strip);
      const rawLines = String(res?.data?.text || "")
        .split(/\r?\n/)
        .map((ln) => ln.trim())
        .filter((ln) => ln.length > 0);

      if (rawLines.length === slice.length) {
        for (const ln of rawLines) {
          const val = parseDigitsLine(ln);
          if (val !== null) extracted.push(val);
        }
      } else {
        await worker.setParameters({
          tessedit_char_whitelist: "0123456789",
          tessedit_pageseg_mode: "7",
        });
        for (const tile of slice) {
          const padded = packVerticalStrip([tile]);
          const singleRes = await worker.recognize(padded);
          const val = parseDigitsLine(singleRes?.data?.text || "");
          if (val !== null) extracted.push(val);
        }
        await worker.setParameters({
          tessedit_char_whitelist: "0123456789",
          tessedit_pageseg_mode: "6",
        });
      }
    }

    try {
      await worker.setParameters({
        tessedit_char_whitelist: "",
        tessedit_pageseg_mode: "3",
      });
    } catch (_) {}

    onProgress({ phase: "done", done: cleanCrops.length, total: cleanCrops.length });
    const uniqueSorted = Array.from(new Set(extracted)).sort((a, b) => a - b);

    return {
      fileName: file.name || "capture.png",
      plateCount: boxes.length,
      numbers: uniqueSorted,
      method: "plate-batch",
    };
  }

  function detectOutliers(sortedNumbers) {
    const arr = (sortedNumbers || []).slice().sort((a, b) => a - b);
    const outlierSet = new Set();
    if (arr.length < 10) return outlierSet;

    const q1 = arr[Math.floor((arr.length - 1) * 0.25)];
    const med = arr[Math.floor((arr.length - 1) * 0.5)];
    const q3 = arr[Math.floor((arr.length - 1) * 0.75)];
    const iqr = Math.max(1000, q3 - q1);
    const lowFence = med >= 1000 ? Math.min(q1 - iqr * 3.0, Math.round(med * 0.12)) : 0;
    const highFence = Math.max(q3 + iqr * 3.2, Math.round(med * 2.2));

    for (const n of arr) {
      if ((med >= 1000 && n < 100) || n < lowFence || n > highFence) {
        outlierSet.add(n);
      }
    }
    return outlierSet;
  }

  global.GoldrichOcr = {
    detectVaultPlates,
    recognizeScreenshot,
    detectOutliers,
  };
})(typeof window !== "undefined" ? window : globalThis);
