import { useCallback, useEffect, useRef, useState } from 'react';

export function useEmergencySiren(activeScope: boolean) {
  const [sirenOn, setSirenOn] = useState(false);
  const [strobeOn, setStrobeOn] = useState(false);
  const [strobePhase, setStrobePhase] = useState(false);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sweepIntervalRef = useRef<number | null>(null);
  const strobeIntervalRef = useRef<number | null>(null);
  const vibrateIntervalRef = useRef<number | null>(null);

  const stopAudio = useCallback(() => {
    if (sweepIntervalRef.current !== null) {
      window.clearInterval(sweepIntervalRef.current);
      sweepIntervalRef.current = null;
    }
    if (vibrateIntervalRef.current !== null) {
      window.clearInterval(vibrateIntervalRef.current);
      vibrateIntervalRef.current = null;
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(0);
      }
    } catch {
      // ignore
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
    }
  }, []);

  const stopStrobe = useCallback(() => {
    if (strobeIntervalRef.current !== null) {
      window.clearInterval(strobeIntervalRef.current);
      strobeIntervalRef.current = null;
    }
    setStrobePhase(false);
  }, []);

  const stopAll = useCallback(() => {
    setSirenOn(false);
    setStrobeOn(false);
    stopAudio();
    stopStrobe();
  }, [stopAudio, stopStrobe]);

  // Guaranteed cleanup when modal closes or component unmounts
  useEffect(() => {
    if (!activeScope) {
      stopAll();
    }
    return () => {
      stopAudio();
      stopStrobe();
    };
  }, [activeScope, stopAll, stopAudio, stopStrobe]);

  // Manage high-decibel dual-frequency oscillating Web Audio siren
  useEffect(() => {
    if (!sirenOn || !activeScope) {
      stopAudio();
      return;
    }
    const AudioCtx =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : null;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;

      // Compressor limiter prevents speaker clipping while keeping perceived loudness high
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-6, ctx.currentTime);
      compressor.knee.setValueAtTime(12, ctx.currentTime);
      compressor.ratio.setValueAtTime(12, ctx.currentTime);
      compressor.connect(ctx.destination);

      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(0.85, ctx.currentTime);
      masterGain.connect(compressor);

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc2.type = 'square';
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.45, ctx.currentTime);

      osc1.connect(masterGain);
      osc2.connect(subGain);
      subGain.connect(masterGain);

      let high = true;
      const pulseSweep = () => {
        if (!audioCtxRef.current) return;
        const now = ctx.currentTime;
        const target = high ? 1480 : 720;
        const harmony = high ? 1520 : 695;
        osc1.frequency.cancelScheduledValues(now);
        osc2.frequency.cancelScheduledValues(now);
        osc1.frequency.linearRampToValueAtTime(target, now + 0.34);
        osc2.frequency.linearRampToValueAtTime(harmony, now + 0.34);
        high = !high;
      };

      osc1.frequency.setValueAtTime(720, ctx.currentTime);
      osc2.frequency.setValueAtTime(695, ctx.currentTime);
      osc1.start();
      osc2.start();
      pulseSweep();
      sweepIntervalRef.current = window.setInterval(pulseSweep, 380);

      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate([300, 120, 300, 120]);
        vibrateIntervalRef.current = window.setInterval(() => {
          try {
            navigator.vibrate([300, 120, 300, 120]);
          } catch {
            // ignore
          }
        }, 900);
      }
    } catch {
      setSirenOn(false);
    }

    return () => stopAudio();
  }, [sirenOn, activeScope, stopAudio]);

  // Manage high-contrast flashing strobe phase
  useEffect(() => {
    if (!strobeOn || !activeScope) {
      stopStrobe();
      return;
    }
    strobeIntervalRef.current = window.setInterval(() => {
      setStrobePhase((p) => !p);
    }, 180);
    return () => stopStrobe();
  }, [strobeOn, activeScope, stopStrobe]);

  const toggleBoth = useCallback(() => {
    if (sirenOn || strobeOn) {
      stopAll();
    } else {
      setSirenOn(true);
      setStrobeOn(true);
    }
  }, [sirenOn, strobeOn, stopAll]);

  return {
    sirenOn,
    strobeOn,
    strobePhase,
    isActive: sirenOn || strobeOn,
    toggleSiren: () => setSirenOn((v) => !v),
    toggleStrobe: () => setStrobeOn((v) => !v),
    toggleBoth,
    stopAll,
  };
}
