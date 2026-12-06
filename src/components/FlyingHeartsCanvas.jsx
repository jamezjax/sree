import React, { useEffect, useRef } from 'react';
import pinkHeartSrc from '../assets/pink-heart.png';

const MAX_HEARTS = 180;
const SPAWN_INTERVAL_MS = 95;
const MIN_TRAVEL_PX = 24;

/**
 * Renders pre-glowed pink heart clusters (5-6 small hearts per burst)
 * that fly smoothly across the page as the user moves the pointer.
 */
export default function FlyingHeartsCanvas() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return undefined;

    let rafId = 0;
    let cancelled = false;
    let dpr = 1;
    let width = window.innerWidth;
    let height = window.innerHeight;

    let glowSprite = null;
    let spriteAspect = 128 / 117;

    const heartImg = new Image();
    heartImg.decoding = 'async';
    heartImg.src = pinkHeartSrc;
    heartImg.onload = () => {
      if (cancelled) return;
      spriteAspect = heartImg.width / Math.max(1, heartImg.height);
      const pad = 20;
      const off = document.createElement('canvas');
      off.width = heartImg.width + pad * 2;
      off.height = heartImg.height + pad * 2;
      const octx = off.getContext('2d');
      if (octx) {
        octx.shadowColor = 'rgba(255, 92, 168, 0.55)';
        octx.shadowBlur = 12;
        octx.drawImage(heartImg, pad, pad);
        glowSprite = off;
      }
    };

    const syncSize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
    };

    syncSize();
    window.addEventListener('resize', syncSize);

    const hearts = [];
    let lastSpawnTime = 0;
    let lastX = null;
    let lastY = null;

    const spawnCluster = (x, y, moveVx, moveVy) => {
      const groupSize = Math.random() < 0.5 ? 5 : 6;
      const baseAngle = Math.atan2(moveVy, moveVx);

      for (let i = 0; i < groupSize; i += 1) {
        if (hearts.length >= MAX_HEARTS) {
          hearts.shift();
        }

        const spreadAngle =
          (i / groupSize) * Math.PI * 2 + (Math.random() - 0.5) * 0.65;
        const speed = 28 + Math.random() * 56;
        const size = 10 + Math.random() * 13; // Small 10-23px pink hearts

        hearts.push({
          x: x + (Math.random() - 0.5) * 18,
          y: y + (Math.random() - 0.5) * 18,
          vx:
            Math.cos(spreadAngle) * speed +
            Math.cos(baseAngle) * Math.min(60, Math.hypot(moveVx, moveVy) * 0.18),
          vy:
            Math.sin(spreadAngle) * (speed * 0.55) -
            (55 + Math.random() * 65) +
            Math.sin(baseAngle) * Math.min(40, Math.hypot(moveVx, moveVy) * 0.12),
          size,
          rot: (Math.random() - 0.5) * 0.6,
          rotSpeed: (Math.random() - 0.5) * 1.4,
          swayAmp: 12 + Math.random() * 22,
          swayFreq: 2.2 + Math.random() * 2.4,
          swayPhase: Math.random() * Math.PI * 2,
          age: 0,
          life: 1.55 + Math.random() * 0.95,
          peakAlpha: 0.72 + Math.random() * 0.25,
        });
      }
    };

    const handleMove = (clientX, clientY) => {
      const now = performance.now();
      if (lastX === null || lastY === null) {
        lastX = clientX;
        lastY = clientY;
        lastSpawnTime = now;
        spawnCluster(clientX, clientY, 0, -40);
        return;
      }

      const dx = clientX - lastX;
      const dy = clientY - lastY;
      const dist = Math.hypot(dx, dy);

      if (dist >= MIN_TRAVEL_PX && now - lastSpawnTime >= SPAWN_INTERVAL_MS) {
        const elapsed = Math.max(0.016, (now - lastSpawnTime) * 0.001);
        spawnCluster(clientX, clientY, dx / elapsed, dy / elapsed);
        lastX = clientX;
        lastY = clientY;
        lastSpawnTime = now;
      }
    };

    const onPointerMove = (e) => {
      handleMove(e.clientX, e.clientY);
    };

    const onTouchMove = (e) => {
      if (e.touches && e.touches[0]) {
        handleMove(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });

    let prevTime = performance.now();

    const render = (now) => {
      if (cancelled) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) * 0.001));
      prevTime = now;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (glowSprite && hearts.length > 0) {
        for (let i = hearts.length - 1; i >= 0; i -= 1) {
          const h = hearts[i];
          h.age += dt;
          if (h.age >= h.life) {
            hearts.splice(i, 1);
            continue;
          }

          const progress = h.age / h.life;
          // Gentle deceleration & upward buoyancy
          h.vx *= 1 - Math.min(0.9, dt * 0.85);
          h.vy -= 18 * dt;
          h.x += h.vx * dt + Math.cos(h.age * h.swayFreq + h.swayPhase) * h.swayAmp * dt;
          h.y += h.vy * dt;
          h.rot += h.rotSpeed * dt;

          // Smooth scale-in & fade-out curve
          const popScale = progress < 0.14 ? 0.45 + 0.55 * (progress / 0.14) : 1 - 0.15 * progress;
          const fadeIn = progress < 0.12 ? progress / 0.12 : 1;
          const fadeOut = progress > 0.52 ? 1 - (progress - 0.52) / 0.48 : 1;
          const alpha = Math.max(0, Math.min(1, fadeIn * fadeOut * h.peakAlpha));

          if (alpha <= 0.01) continue;

          // Account for sprite padding ratio so visible heart matches h.size
          const drawW = h.size * popScale * 1.32;
          const drawH = drawW / spriteAspect;

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.translate(h.x, h.y);
          ctx.rotate(h.rot);
          ctx.drawImage(glowSprite, -drawW * 0.5, -drawH * 0.5, drawW, drawH);
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', syncSize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  return <canvas ref={canvasRef} className="hearts-canvas" aria-hidden="true" />;
}
