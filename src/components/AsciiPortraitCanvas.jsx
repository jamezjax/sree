import React, { useEffect, useRef } from 'react';

// Ordered from darkest negative space to brightest dense highlights
const GLYPHS = [' ', '.', ':', '-', '~', '=', '+', '!', '*', '?', '%', '#', '8', '@'];
const GLYPH_COUNT = GLYPHS.length;
const BLUR_KERNEL = [0.06, 0.24, 0.4, 0.24, 0.06];

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Separable 2D Gaussian-like blur on grid luminance for fast unsharp masking.
 */
function blurGrid(src, cols, rows) {
  const tmp = new Float32Array(cols * rows);
  const dst = new Float32Array(cols * rows);

  for (let r = 0; r < rows; r += 1) {
    const rowOff = r * cols;
    for (let c = 0; c < cols; c += 1) {
      let acc = 0;
      for (let k = -2; k <= 2; k += 1) {
        const sc = clamp(c + k, 0, cols - 1);
        acc += src[rowOff + sc] * BLUR_KERNEL[k + 2];
      }
      tmp[rowOff + c] = acc;
    }
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      let acc = 0;
      for (let k = -2; k <= 2; k += 1) {
        const sr = clamp(r + k, 0, rows - 1);
        acc += tmp[sr * cols + c] * BLUR_KERNEL[k + 2];
      }
      dst[r * cols + c] = acc;
    }
  }

  return dst;
}

/**
 * Samples the portrait with cover-fit framing anchored on the face so it fills
 * the entire viewport without aspect distortion, then applies unsharp masking
 * and studio focus vignetting so eyes, sunglasses, nose, lips & hair read sharply.
 */
function buildAsciiCells(img, cols, rows, viewportW, viewportH, cropMetricsRef) {
  const offscreen = document.createElement('canvas');
  offscreen.width = cols;
  offscreen.height = rows;
  const ctx = offscreen.getContext('2d', { willReadFrequently: true });

  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;

  const scale = Math.max(viewportW / iw, viewportH / ih);
  const visW = viewportW / scale;
  const visH = viewportH / scale;
  const anchorX = viewportW < viewportH ? 0.57 : 0.54;
  const anchorY = 0.37;

  const sx = clamp(iw * anchorX - visW * 0.5, 0, Math.max(0, iw - visW));
  const sy = clamp(ih * anchorY - visH * 0.5, 0, Math.max(0, ih - visH));

  if (cropMetricsRef) {
    cropMetricsRef.current = { sx, sy, visW, visH, iw, ih };
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, visW, visH, 0, 0, cols, rows);

  const { data } = ctx.getImageData(0, 0, cols, rows);
  const rawLuma = new Float32Array(cols * rows);

  for (let i = 0; i < cols * rows; i += 1) {
    const p = i * 4;
    rawLuma[i] = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
  }

  const blurLuma = blurGrid(rawLuma, cols, rows);
  const sharp = new Float32Array(cols * rows);
  for (let i = 0; i < cols * rows; i += 1) {
    sharp[i] = clamp(rawLuma[i] + (rawLuma[i] - blurLuma[i]) * 1.45, 0, 1);
  }

  const cells = [];
  let seedState = 4242;
  const rand = () => {
    seedState = (seedState * 16807) % 2147483647;
    return (seedState - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      const l = sharp[idx];

      const lL = sharp[r * cols + Math.max(0, c - 1)];
      const lR = sharp[r * cols + Math.min(cols - 1, c + 1)];
      const lU = sharp[Math.max(0, r - 1) * cols + c];
      const lD = sharp[Math.min(rows - 1, r + 1) * cols + c];
      const edge = Math.hypot(lR - lL, lD - lU);

      const u = (c + 0.5) / cols;
      const v = (r + 0.5) / rows;

      const dx = (u - 0.53) / 0.58;
      const dy = (v - 0.48) / 0.68;
      const radial = Math.hypot(dx, dy);
      const vignette = 1 - 0.52 * smoothstep(0.55, 1.25, radial);

      const adjusted = clamp((l - 0.09) / 0.88, 0, 1);
      const curved = Math.pow(adjusted, 1.18);
      const boosted = clamp(curved + edge * 0.28, 0, 1) * vignette;

      if (boosted < 0.07) continue;
      const glyphIdx = clamp(Math.round(boosted * (GLYPH_COUNT - 1)), 1, GLYPH_COUNT - 1);

      const s1 = rand();
      const s2 = rand();
      const s3 = rand();

      const startT = clamp(0.36 * v + 0.26 * (1 - boosted) + 0.16 * s1, 0, 0.62);

      cells.push({
        c,
        r,
        u,
        v,
        luma: boosted,
        glyphIdx,
        startT,
        s1,
        s2,
        s3,
      });
    }
  }

  return cells;
}

/**
 * Pre-renders every ASCII glyph into a high-DPI sprite atlas so 60 FPS animation
 * uses fast cached drawImage blits instead of per-frame fillText.
 */
function buildGlyphAtlas(cellW, cellH, dpr) {
  const spriteW = Math.max(4, Math.ceil(cellW * dpr));
  const spriteH = Math.max(6, Math.ceil(cellH * dpr));

  const atlas = document.createElement('canvas');
  atlas.width = spriteW * GLYPH_COUNT;
  atlas.height = spriteH;

  const actx = atlas.getContext('2d');
  const fontSize = Math.max(6, Math.round(spriteH * 0.92));
  actx.font = `700 ${fontSize}px "JetBrains Mono", "Fira Code", Consolas, "Courier New", monospace`;
  actx.textAlign = 'center';
  actx.textBaseline = 'middle';

  for (let i = 1; i < GLYPH_COUNT; i += 1) {
    const t = i / (GLYPH_COUNT - 1);
    const lum = Math.round(88 + 167 * Math.pow(t, 0.78));
    const cx = i * spriteW + spriteW * 0.5;
    const cy = spriteH * 0.52;

    if (t > 0.68) {
      actx.shadowColor = 'rgba(255, 255, 255, 0.34)';
      actx.shadowBlur = Math.max(1, spriteH * 0.16);
    } else {
      actx.shadowBlur = 0;
    }

    actx.fillStyle = `rgb(${lum}, ${lum}, ${Math.min(255, lum + 5)})`;
    actx.fillText(GLYPHS[i], cx, cy);
  }

  return { atlas, spriteW, spriteH };
}

export default function AsciiPortraitCanvas({
  imageSrc,
  revealRef,
  shimmerRef,
  scanPosRef,
  mouseRef,
  audioStateRef,
  cropMetricsRef,
  onReady,
}) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    let rafId = 0;
    let cancelled = false;
    let resizeObserver = null;
    let removeResizeListener = null;

    const img = new Image();
    img.decoding = 'async';
    img.src = imageSrc;

    const init = () => {
      if (cancelled) return;

      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) {
        onReady?.();
        return;
      }

      let cw = 0;
      let ch = 0;
      let dpr = 1;
      let cols = 196;
      let rows = 71;
      let cellW = 8;
      let cellH = 12;
      let cells = [];
      let atlasData = null;

      const rebuildGrid = () => {
        const rect = canvas.getBoundingClientRect();
        const cssW = Math.max(1, rect.width);
        const cssH = Math.max(1, rect.height);
        dpr = Math.min(window.devicePixelRatio || 1, 2);

        const targetW = Math.max(1, Math.round(cssW * dpr));
        const targetH = Math.max(1, Math.round(cssH * dpr));

        const nextCols = clamp(Math.round(cssW / 7.4), 96, 224);
        const cssCellW = cssW / nextCols;
        const cssCellH = cssCellW / 0.64;
        const nextRows = Math.max(24, Math.round(cssH / cssCellH));

        if (
          canvas.width !== targetW ||
          canvas.height !== targetH ||
          nextCols !== cols ||
          nextRows !== rows ||
          !atlasData
        ) {
          canvas.width = targetW;
          canvas.height = targetH;
          cw = targetW;
          ch = targetH;
          cols = nextCols;
          rows = nextRows;

          cellW = cw / cols;
          cellH = ch / rows;

          cells = buildAsciiCells(img, cols, rows, cssW, cssH, cropMetricsRef);
          atlasData = buildGlyphAtlas(cellW / dpr, cellH / dpr, dpr);
        }
      };

      rebuildGrid();
      window.addEventListener('resize', rebuildGrid);
      removeResizeListener = () => window.removeEventListener('resize', rebuildGrid);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(rebuildGrid);
        resizeObserver.observe(canvas);
      }

      onReady?.();

      const startTime = performance.now();

      const render = (now) => {
        if (cancelled) return;

        const time = (now - startTime) * 0.001;
        const reveal = revealRef.current;
        const shimmer = shimmerRef.current;
        const scanPos = scanPosRef.current;
        const mx = mouseRef.current.x;
        const my = mouseRef.current.y;
        const mouseActive = mouseRef.current.active;

        const audio = audioStateRef?.current || {
          bass: 0,
          mids: 0,
          highs: 0,
          beatPulse: 0,
          musicPhase: time,
          beatWaveY: -0.3,
        };

        ctx.clearRect(0, 0, cw, ch);

        if (reveal > 0.004 && atlasData) {
          const { atlas, spriteW, spriteH } = atlasData;
          const maxIdx = GLYPH_COUNT - 1;
          const normMx = mx * 0.5 + 0.5;
          const normMy = my * 0.5 + 0.5;
          const flowPhase = audio.musicPhase;
          const bassLift = audio.bass;
          const midsFlow = audio.mids;
          const highsSpark = audio.highs;
          const beatPulse = audio.beatPulse;
          const beatWaveY = audio.beatWaveY;

          for (let i = 0; i < cells.length; i += 1) {
            const cell = cells[i];
            const localP = smoothstep(cell.startT, cell.startT + 0.36, reveal);
            if (localP <= 0.01) continue;

            const scatter = Math.pow(1 - localP, 2.15);

            // Particle scatter assembly from pure black void
            const scatterDx =
              (cell.s2 - 0.5) * cw * 0.24 * scatter +
              Math.sin(cell.r * 0.75 + time * 4.2 + cell.s1 * 6.28) * cw * 0.025 * scatter;
            const scatterDy = (0.14 + 0.14 * cell.s3) * ch * scatter;

            // Subtle melodic horizontal sway flowing gently with the music
            const musicSwayDx =
              Math.sin(cell.v * 6.2 + flowPhase * 1.2) *
              cellW *
              (0.06 + 0.18 * midsFlow);

            // Traveling horizontal scanline displacement (from GSAP state transitions + gentle beat pulse)
            let scanDx = 0;
            let scanWave = 0;
            if (shimmer > 0.005) {
              const distToScan = cell.v - scanPos;
              scanWave = Math.exp(-(distToScan * distToScan) / 0.022) * shimmer;
              scanDx +=
                Math.sin(cell.r * 1.15 + time * 16.0 + cell.s2 * 4.0) *
                cellW *
                3.2 *
                scanWave;
            }
            if (beatPulse > 0.08) {
              const distToBeat = cell.v - beatWaveY;
              const beatBand = Math.exp(-(distToBeat * distToBeat) / 0.03) * beatPulse;
              scanWave = Math.max(scanWave, beatBand * 0.35);
              scanDx +=
                Math.sin(cell.r * 0.9 + flowPhase * 6.0 + cell.s2 * 3.14) *
                cellW *
                0.7 *
                beatBand;
            }

            // Responsive interactive ripple & displacement near mouse cursor
            let mouseDx = 0;
            let mouseDy = 0;
            let mouseLift = 0;
            if (mouseActive) {
              const dmX = cell.u - normMx;
              const dmY = cell.v - normMy;
              const distSq = dmX * dmX + dmY * dmY;
              if (distSq < 0.048) {
                const falloff = 1 - distSq / 0.048;
                const dist = Math.sqrt(distSq) || 0.001;
                mouseDx = (dmX / dist) * cellW * 1.9 * falloff;
                mouseDy = (dmY / dist) * cellH * 1.45 * falloff;
                mouseLift = falloff;
              }
            }

            // Living ASCII shimmer wave flowing continuously
            const livingWave =
              Math.sin(cell.c * 0.2 + flowPhase * 1.2 + cell.s1 * 3.14) *
              Math.cos(cell.r * 0.25 - flowPhase * 0.85 + cell.s2 * 3.14);

            let gIdx = cell.glyphIdx;

            if (localP < 0.86) {
              const scramble = Math.floor(
                ((cell.s1 * 13 + time * 18 + cell.c * 0.37) % 1) * maxIdx
              );
              gIdx = Math.max(
                1,
                Math.min(maxIdx, Math.round(scramble * (1 - localP) + gIdx * localP))
              );
            } else if (scanWave > 0.16) {
              const glitchStep = Math.round(Math.sin(time * 22 + cell.s3 * 20) * 2.5 * scanWave);
              gIdx = clamp(gIdx + glitchStep, 1, maxIdx);
            } else if (mouseLift > 0.16) {
              gIdx = clamp(gIdx + Math.round(livingWave * 2.4), 1, maxIdx);
            } else {
              // Gentle music-reactive character pulse
              const threshold = 0.78 - highsSpark * 0.1 - bassLift * 0.05;
              if (livingWave > threshold && gIdx > 2 && gIdx < maxIdx) {
                gIdx = clamp(gIdx + 1, 1, maxIdx);
              } else if (livingWave < -0.78 && gIdx > 2) {
                gIdx = clamp(gIdx - 1, 1, maxIdx);
              }
            }

            const drawX = cell.c * cellW + scatterDx + musicSwayDx + scanDx + mouseDx;
            const drawY = cell.r * cellH + scatterDy + mouseDy;

            const alpha = localP < 0.45 ? localP / 0.45 : 1;
            if (alpha < 0.99) {
              ctx.globalAlpha = alpha;
            } else if (ctx.globalAlpha !== 1) {
              ctx.globalAlpha = 1;
            }

            ctx.drawImage(
              atlas,
              gIdx * spriteW,
              0,
              spriteW,
              spriteH,
              drawX,
              drawY,
              cellW * 1.03,
              cellH * 1.03
            );
          }

          if (ctx.globalAlpha !== 1) {
            ctx.globalAlpha = 1;
          }
        }

        rafId = requestAnimationFrame(render);
      };

      rafId = requestAnimationFrame(render);
    };

    if (img.complete && img.naturalWidth > 0) {
      init();
    } else {
      img.onload = init;
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      removeResizeListener?.();
      resizeObserver?.disconnect();
    };
  }, [imageSrc, revealRef, shimmerRef, scanPosRef, mouseRef, audioStateRef, cropMetricsRef, onReady]);

  return <canvas ref={canvasRef} className="ascii-canvas" aria-hidden="true" />;
}
