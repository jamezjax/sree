import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useMotionValue, useSpring, useTransform } from 'framer-motion';
import gsap from 'gsap';
import portraitSrc from './assets/portrait.jpg';
import bgmSrc from './assets/bgm.mp3';
import AsciiPortraitCanvas from './components/AsciiPortraitCanvas.jsx';
import FlyingHeartsCanvas from './components/FlyingHeartsCanvas.jsx';
import EyeSurpriseOverlay from './components/EyeSurpriseOverlay.jsx';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export default function App() {
  const [assetReady, setAssetReady] = useState(false);
  const [surpriseBurst, setSurpriseBurst] = useState(0);

  const stageRef = useRef(null);
  const frameRef = useRef(null);
  const audioFlowLayerRef = useRef(null);
  const motionLayerRef = useRef(null);
  const audioRef = useRef(null);
  const audioGraphRef = useRef(null);
  const pendingCtxRef = useRef(null);
  const surpriseTimerRef = useRef(null);
  const cropMetricsRef = useRef({
    sx: 0,
    sy: 0,
    visW: 645,
    visH: 452,
    iw: 645,
    ih: 452,
  });

  // Shared 60 FPS animation refs read by the ASCII canvas renderer
  const revealRef = useRef(0);
  const shimmerRef = useRef(0);
  const scanPosRef = useRef(-0.2);
  const mouseRef = useRef({ x: 0, y: 0, active: false });
  const audioStateRef = useRef({
    bass: 0,
    mids: 0,
    highs: 0,
    beatPulse: 0,
    musicPhase: 0,
    beatWaveY: -0.3,
  });

  // Framer Motion springs for responsive desktop mouse-following 3D parallax
  const pointerX = useMotionValue(0);
  const pointerY = useMotionValue(0);

  const smoothX = useSpring(pointerX, { stiffness: 78, damping: 18, mass: 0.7 });
  const smoothY = useSpring(pointerY, { stiffness: 78, damping: 18, mass: 0.7 });

  const parallaxTranslateX = useTransform(smoothX, [-1, 1], [-48, 48]);
  const parallaxTranslateY = useTransform(smoothY, [-1, 1], [-38, 38]);
  const parallaxRotateY = useTransform(smoothX, [-1, 1], [-11.5, 11.5]);
  const parallaxRotateX = useTransform(smoothY, [-1, 1], [9.2, -9.2]);

  const handleReady = useCallback(() => {
    setAssetReady(true);
  }, []);

  // Detect clicks directly on the portrait's eyes (accounting for dynamic crop & transforms)
  const handleStageClick = useCallback((e) => {
    const frame = frameRef.current;
    if (!frame) return;

    const rect = frame.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const u = (e.clientX - rect.left) / rect.width;
    const v = (e.clientY - rect.top) / rect.height;
    const { sx, sy, visW, visH, iw, ih } = cropMetricsRef.current;

    const origX = (sx + u * visW) / iw;
    const origY = (sy + v * visH) / ih;

    const inLeftEye = origX >= 0.42 && origX <= 0.575 && origY >= 0.32 && origY <= 0.45;
    const inRightEye = origX >= 0.585 && origX <= 0.73 && origY >= 0.29 && origY <= 0.43;

    if (inLeftEye || inRightEye) {
      setSurpriseBurst((prev) => prev + 1);
      if (surpriseTimerRef.current) {
        clearTimeout(surpriseTimerRef.current);
      }
      surpriseTimerRef.current = setTimeout(() => {
        setSurpriseBurst(0);
      }, 5000);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (surpriseTimerRef.current) {
        clearTimeout(surpriseTimerRef.current);
      }
    };
  }, []);

  // Continuous background music + Web Audio frequency analysis
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return undefined;

    let rafId = 0;
    let cancelled = false;
    let avgBass = 0.2;
    let lastBeatTime = 0;
    let lastTime = performance.now();

    // Only route audio through Web Audio AnalyserNode once AudioContext is actually
    // running, so a suspended AudioContext never mutes direct <audio autoPlay> output.
    const attachAnalyzerIfRunning = () => {
      if (audioGraphRef.current) {
        if (audioGraphRef.current.ctx.state === 'suspended') {
          audioGraphRef.current.ctx.resume().catch(() => {});
        }
        return;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = pendingCtxRef.current || new AudioCtx();
      pendingCtxRef.current = ctx;

      const connect = () => {
        if (audioGraphRef.current || ctx.state !== 'running') return;
        try {
          const source = ctx.createMediaElementSource(audioEl);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.82;

          source.connect(analyser);
          analyser.connect(ctx.destination);

          const freqData = new Uint8Array(analyser.frequencyBinCount);
          audioGraphRef.current = { ctx, source, analyser, freqData };
        } catch {
          // Audio element remains directly connected to speakers
        }
      };

      if (ctx.state === 'running') {
        connect();
      } else {
        ctx.resume().then(connect).catch(() => {});
      }
    };

    const cleanupGestureListeners = () => {
      window.removeEventListener('pointerdown', unlockOnGesture, true);
      window.removeEventListener('mousedown', unlockOnGesture, true);
      window.removeEventListener('touchstart', unlockOnGesture, true);
      window.removeEventListener('keydown', unlockOnGesture, true);
      window.removeEventListener('click', unlockOnGesture, true);
    };

    const tryAutoplayUnmuted = () => {
      audioEl.muted = false;
      audioEl.volume = 1;

      if (!audioEl.paused && !audioEl.muted) {
        attachAnalyzerIfRunning();
        cleanupGestureListeners();
        return;
      }

      const playPromise = audioEl.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            attachAnalyzerIfRunning();
            cleanupGestureListeners();
          })
          .catch(() => {
            // If browser blocks unmuted autoplay, pre-stream muted so first gesture unmutes instantly
            if (audioEl.paused) {
              audioEl.muted = true;
              audioEl.play().catch(() => {});
            }
          });
      }
    };

    // Attempt immediate unmuted autoplay on page open
    tryAutoplayUnmuted();

    const onCanPlay = () => {
      if (audioEl.paused || audioEl.muted) {
        tryAutoplayUnmuted();
      }
    };
    audioEl.addEventListener('canplay', onCanPlay, { once: true });

    function unlockOnGesture() {
      audioEl.muted = false;
      audioEl.volume = 1;
      attachAnalyzerIfRunning();
      if (audioEl.paused) {
        const p = audioEl.play();
        if (p && typeof p.then === 'function') {
          p.then(() => {
            attachAnalyzerIfRunning();
            cleanupGestureListeners();
          }).catch(() => {});
        }
      } else {
        cleanupGestureListeners();
      }
    }

    window.addEventListener('pointerdown', unlockOnGesture, true);
    window.addEventListener('mousedown', unlockOnGesture, true);
    window.addEventListener('touchstart', unlockOnGesture, true);
    window.addEventListener('keydown', unlockOnGesture, true);
    window.addEventListener('click', unlockOnGesture, true);

    const tickAudioFlow = (now) => {
      if (cancelled) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) * 0.001));
      lastTime = now;

      const state = audioStateRef.current;
      const graph = audioGraphRef.current;
      const isPlaying =
        !audioEl.paused && !audioEl.muted && graph && graph.ctx.state === 'running';

      let targetBass = 0;
      let targetMids = 0;
      let targetHighs = 0;

      if (isPlaying) {
        graph.analyser.getByteFrequencyData(graph.freqData);
        const bins = graph.freqData;

        // Sample bins (at 44.1/48kHz, fftSize 256 -> ~187Hz per bin)
        const rawBass = (bins[0] + bins[1] + bins[2]) / (3 * 255);
        let midSum = 0;
        for (let i = 3; i <= 14; i += 1) midSum += bins[i];
        const rawMids = midSum / (12 * 255);

        let highSum = 0;
        for (let i = 15; i <= 42; i += 1) highSum += bins[i];
        const rawHighs = highSum / (28 * 255);

        targetBass = rawBass;
        targetMids = rawMids;
        targetHighs = rawHighs;

        // Smooth beat transient detection
        avgBass = lerp(avgBass, rawBass, 0.06);
        if (rawBass > avgBass * 1.24 + 0.08 && now - lastBeatTime > 320) {
          state.beatPulse = Math.min(1, 0.55 + (rawBass - avgBass) * 2.2);
          state.beatWaveY = -0.1;
          lastBeatTime = now;
        }
      }

      state.bass = lerp(state.bass, targetBass, 0.18);
      state.mids = lerp(state.mids, targetMids, 0.14);
      state.highs = lerp(state.highs, targetHighs, 0.16);
      state.beatPulse = Math.max(0, state.beatPulse - dt * 1.9);
      if (state.beatPulse > 0.01) {
        state.beatWaveY += dt * 1.45;
      }

      // Advance musical phase gently with the song
      const flowSpeed = isPlaying ? 0.7 + state.mids * 0.65 + state.bass * 0.45 : 0.65;
      state.musicPhase += dt * flowSpeed;

      // Subtle, restrained music-synced breathing & sway on audioFlowLayer
      const layer = audioFlowLayerRef.current;
      if (layer) {
        const energy = state.bass * 0.55 + state.mids * 0.45;
        const scale = 1 + state.bass * 0.014 + state.beatPulse * 0.005;
        const tx = Math.sin(state.musicPhase * 0.65) * (0.8 + state.mids * 3.5);
        const ty = Math.cos(state.musicPhase * 0.85) * (0.8 + energy * 3.0) - state.bass * 1.6;
        const ry = Math.sin(state.musicPhase * 0.6) * (0.2 + state.mids * 0.85);
        const rx = Math.cos(state.musicPhase * 0.8) * (0.15 + state.bass * 0.6);
        const rz = Math.sin(state.musicPhase * 0.45) * (0.05 + energy * 0.25);

        layer.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) rotateZ(${rz.toFixed(2)}deg)`;
      }

      rafId = requestAnimationFrame(tickAudioFlow);
    };

    rafId = requestAnimationFrame(tickAudioFlow);

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      audioEl.removeEventListener('canplay', onCanPlay);
      cleanupGestureListeners();
    };
  }, []);

  // Desktop mouse parallax + cursor interaction
  useEffect(() => {
    const isTouchDevice =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(pointer: coarse)').matches;

    if (isTouchDevice) return undefined;

    const handlePointerMove = (e) => {
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = (e.clientY / window.innerHeight) * 2 - 1;
      pointerX.set(nx);
      pointerY.set(ny);
      mouseRef.current.x = nx;
      mouseRef.current.y = ny;
      mouseRef.current.active = true;
    };

    const handlePointerLeave = () => {
      pointerX.set(0);
      pointerY.set(0);
      mouseRef.current.active = false;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('mouseleave', handlePointerLeave);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handlePointerLeave);
    };
  }, [pointerX, pointerY]);

  // GSAP intro assembly reveal + continuous multi-state floating, zoom & 3D motion
  useEffect(() => {
    if (!assetReady) return undefined;

    const ctx = gsap.context(() => {
      const animState = {
        reveal: 0,
        shimmer: 0,
        scanPos: -0.2,
      };

      const syncUniforms = () => {
        revealRef.current = animState.reveal;
        shimmerRef.current = animState.shimmer;
        scanPosRef.current = animState.scanPos;
      };

      gsap.set(motionLayerRef.current, {
        xPercent: 0,
        yPercent: 0,
        scale: 0.96,
        rotationX: 2.2,
        rotationY: -2.6,
        rotationZ: -0.45,
        transformPerspective: 1200,
      });

      const introTl = gsap.timeline({ onUpdate: syncUniforms });

      introTl
        .to(
          animState,
          {
            reveal: 1,
            duration: 3.2,
            ease: 'power2.out',
          },
          0
        )
        .to(
          motionLayerRef.current,
          {
            scale: 1,
            rotationX: 0,
            rotationY: 0,
            rotationZ: 0,
            duration: 3.3,
            ease: 'power3.out',
          },
          0
        );

      const loopTl = gsap.timeline({
        repeat: -1,
        delay: 3.2,
        onUpdate: syncUniforms,
      });

      loopTl
        .to(motionLayerRef.current, {
          xPercent: 1.0,
          yPercent: -1.1,
          scale: 1.05,
          rotationY: 2.2,
          rotationX: 1.3,
          rotationZ: 0.4,
          duration: 4.5,
          ease: 'sine.inOut',
        })
        .fromTo(
          animState,
          { shimmer: 0, scanPos: -0.15 },
          {
            shimmer: 0.85,
            scanPos: 1.15,
            duration: 1.5,
            ease: 'power1.inOut',
          },
          '>-0.5'
        )
        .to(
          animState,
          {
            shimmer: 0,
            duration: 0.6,
            ease: 'sine.out',
          },
          '>-0.35'
        )
        .to(
          motionLayerRef.current,
          {
            xPercent: -1.1,
            yPercent: 0.7,
            scale: 1.12,
            rotationY: -2.3,
            rotationX: -1.2,
            rotationZ: -0.45,
            duration: 4.6,
            ease: 'power1.inOut',
          },
          '<-1.1'
        )
        .to(motionLayerRef.current, {
          xPercent: 0.8,
          yPercent: 1.0,
          scale: 1.04,
          rotationY: 1.6,
          rotationX: -1.3,
          rotationZ: 0.3,
          duration: 4.4,
          ease: 'sine.inOut',
        })
        .to(motionLayerRef.current, {
          xPercent: 0,
          yPercent: 0,
          scale: 1,
          rotationY: 0,
          rotationX: 0,
          rotationZ: 0,
          duration: 4.4,
          ease: 'sine.inOut',
        });
    }, stageRef);

    return () => ctx.revert();
  }, [assetReady]);

  return (
    <main ref={stageRef} className="stage" onClick={handleStageClick}>
      <audio ref={audioRef} src={bgmSrc} autoPlay loop preload="auto" playsInline />
      <motion.div
        className="parallax-layer"
        style={{
          x: parallaxTranslateX,
          y: parallaxTranslateY,
          rotateY: parallaxRotateY,
          rotateX: parallaxRotateX,
          transformPerspective: 1200,
        }}
      >
        <div ref={audioFlowLayerRef} className="audio-flow-layer">
          <div ref={motionLayerRef} className="motion-layer">
            <div ref={frameRef} className="ascii-frame">
              <AsciiPortraitCanvas
                imageSrc={portraitSrc}
                revealRef={revealRef}
                shimmerRef={shimmerRef}
                scanPosRef={scanPosRef}
                mouseRef={mouseRef}
                audioStateRef={audioStateRef}
                cropMetricsRef={cropMetricsRef}
                onReady={handleReady}
              />
            </div>
          </div>
        </div>
      </motion.div>
      <FlyingHeartsCanvas />
      <EyeSurpriseOverlay activeBurst={surpriseBurst} />
    </main>
  );
}
