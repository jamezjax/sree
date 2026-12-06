import React, { useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import catTulipsSrc from '../assets/cat-tulips.png';

const LOVE_TEXT_COLORS = ['#ff85bc', '#ffb8d9', '#ffffff', '#ff5ca8', '#ffd6ea'];

function createLoveSplashes(seed) {
  // Stratified 6x6 grid = 36 small "love u" splashes spread across the whole screen
  const cols = 6;
  const rows = 6;
  const items = [];
  let s = (seed + 1) * 9301 + 49297;
  const rand = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const idx = r * cols + c;
      const xPct = ((c + 0.15 + rand() * 0.7) / cols) * 90 + 4;
      const yPct = ((r + 0.15 + rand() * 0.7) / rows) * 88 + 5;
      const delay = rand() * 0.48;
      const duration = 3.9 + rand() * 0.65;
      const rot = (rand() - 0.5) * 34;
      const driftY = -18 - rand() * 24;
      const driftX = (rand() - 0.5) * 26;
      const fontSize = 13 + Math.round(rand() * 9);
      const color = LOVE_TEXT_COLORS[idx % LOVE_TEXT_COLORS.length];

      items.push({
        id: `${seed}-${idx}`,
        xPct,
        yPct,
        delay,
        duration,
        rot,
        driftY,
        driftX,
        fontSize,
        color,
      });
    }
  }

  return items;
}

/**
 * Displays the transparent cat-with-tulips sticker and 36 "love u" splashes
 * across the screen for 5 seconds when the portrait's eyes are clicked.
 */
export default function EyeSurpriseOverlay({ activeBurst }) {
  const splashes = useMemo(() => {
    if (!activeBurst) return [];
    return createLoveSplashes(activeBurst);
  }, [activeBurst]);

  return (
    <div className="surprise-overlay" aria-hidden="true">
      <AnimatePresence mode="wait">
        {activeBurst > 0 && (
          <motion.div
            key={activeBurst}
            className="surprise-burst"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.45, ease: 'easeOut' } }}
          >
            {splashes.map((item) => (
              <motion.span
                key={item.id}
                className="love-splash-text"
                style={{
                  left: `${item.xPct}%`,
                  top: `${item.yPct}%`,
                  fontSize: `${item.fontSize}px`,
                  color: item.color,
                }}
                initial={{
                  opacity: 0,
                  scale: 0.3,
                  rotate: item.rot - 10,
                  x: 0,
                  y: 10,
                }}
                animate={{
                  opacity: [0, 1, 1, 0],
                  scale: [0.3, 1.12, 1, 0.85],
                  rotate: [item.rot - 10, item.rot, item.rot + 4, item.rot - 4],
                  x: [0, item.driftX * 0.4, item.driftX],
                  y: [10, item.driftY * 0.45, item.driftY],
                }}
                transition={{
                  duration: item.duration,
                  delay: item.delay,
                  times: [0, 0.14, 0.78, 1],
                  ease: 'easeOut',
                }}
              >
                love u
              </motion.span>
            ))}

            <motion.div
              className="cat-popup-wrap"
              initial={{ opacity: 0, scale: 0.25, y: 40, rotate: -6 }}
              animate={{
                opacity: [0, 1, 1, 0],
                scale: [0.25, 1.06, 1, 0.88],
                y: [40, -6, 0, -14],
                rotate: [-6, 2.5, -1.5, 0],
              }}
              transition={{
                duration: 4.9,
                times: [0, 0.12, 0.82, 1],
                ease: 'easeInOut',
              }}
            >
              <img
                src={catTulipsSrc}
                alt=""
                className="cat-popup-image"
                draggable={false}
              />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
