import { useEffect, useRef, useState } from 'react';

interface SpeechRecognitionResultLike {
  transcript: string;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<{
    isFinal: boolean;
    0: SpeechRecognitionResultLike;
  }>;
  resultIndex: number;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

export type VoiceSosSensitivity = 'strict' | 'balanced' | 'sensitive';

interface UseVoiceSosTriggerOptions {
  enabled: boolean;
  phrase: string;
  sensitivity?: VoiceSosSensitivity;
  testMode?: boolean;
  onTrigger: (matchedTranscript: string) => void;
  onTestMatch?: (matchedTranscript: string) => void;
}

function normalizeWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function matchesSecretPhrase(
  cleaned: string,
  combined: string,
  rawTarget: string,
  sensitivity: VoiceSosSensitivity,
  isFinalResult: boolean,
): boolean {
  const target = rawTarget.trim().toLowerCase();
  if (target.length < 2) return false;
  if (sensitivity === 'strict') {
    if (!isFinalResult) return false;
    const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(cleaned) || new RegExp(`\\b${escaped}\\b`, 'i').test(combined);
  }
  if (sensitivity === 'sensitive') {
    if (cleaned.includes(target) || combined.includes(target)) return true;
    const targetWords = normalizeWords(target);
    if (targetWords.length < 2) return false;
    const spokenSet = new Set(normalizeWords(combined));
    const hits = targetWords.filter((w) => spokenSet.has(w)).length;
    const needed = targetWords.length >= 3 ? Math.ceil(targetWords.length * 0.75) : targetWords.length;
    return hits >= needed;
  }
  return cleaned.includes(target) || combined.includes(target);
}

export function useVoiceSosTrigger({
  enabled,
  phrase,
  sensitivity = 'balanced',
  testMode = false,
  onTrigger,
  onTestMatch,
}: UseVoiceSosTriggerOptions) {
  const [isListening, setIsListening] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [lastTranscript, setLastTranscript] = useState('');
  const [lastTestMatch, setLastTestMatch] = useState<{ transcript: string; at: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onTriggerRef = useRef(onTrigger);
  const onTestMatchRef = useRef(onTestMatch);
  const phraseRef = useRef(phrase);
  const sensitivityRef = useRef<VoiceSosSensitivity>(sensitivity);
  const testModeRef = useRef(testMode);
  const lastTriggerAtRef = useRef(0);
  const rollingTranscriptRef = useRef('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    onTriggerRef.current = onTrigger;
    onTestMatchRef.current = onTestMatch;
    phraseRef.current = phrase;
    sensitivityRef.current = sensitivity;
    testModeRef.current = testMode;
  }, [onTrigger, onTestMatch, phrase, sensitivity, testMode]);

  const SpeechRecognitionCtor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition)
      : null;

  const isSupported = Boolean(SpeechRecognitionCtor);

  useEffect(() => {
    if (!enabled || !phrase.trim()) {
      setIsListening(false);
      setWakeLockActive(false);
      rollingTranscriptRef.current = '';
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      return;
    }

    if (!SpeechRecognitionCtor) {
      setError('Voice recognition is not supported in this browser. Try Chrome or Edge.');
      return;
    }

    let cancelled = false;
    setError(null);

    const requestWakeLock = async () => {
      try {
        const nav = navigator as unknown as {
          wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
        };
        if (nav.wakeLock && !cancelled) {
          wakeLockRef.current = await nav.wakeLock.request('screen');
          setWakeLockActive(true);
        }
      } catch {
        setWakeLockActive(false);
      }
    };
    void requestWakeLock();

    const startRecognition = () => {
      if (cancelled) return;
      try {
        const Ctor = SpeechRecognitionCtor as new () => SpeechRecognitionLike;
        const rec = new Ctor();
        rec.continuous = true;
        rec.interimResults = true;
        rec.lang = 'en-NG';

        rec.onresult = (ev) => {
          let chunk = '';
          let hasFinal = false;
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            if (ev.results[i]?.isFinal) hasFinal = true;
            chunk += ` ${ev.results[i][0]?.transcript ?? ''}`;
          }
          const cleaned = chunk.trim().toLowerCase();
          if (!cleaned) return;
          const combined = `${rollingTranscriptRef.current} ${cleaned}`.trim().slice(-240);
          rollingTranscriptRef.current = combined;
          setLastTranscript(cleaned.slice(-80));

          if (matchesSecretPhrase(cleaned, combined, phraseRef.current, sensitivityRef.current, hasFinal)) {
            const now = Date.now();
            if (now - lastTriggerAtRef.current > (testModeRef.current ? 2500 : 5000)) {
              lastTriggerAtRef.current = now;
              rollingTranscriptRef.current = '';
              if (testModeRef.current) {
                setLastTestMatch({ transcript: cleaned, at: now });
                onTestMatchRef.current?.(cleaned);
              } else {
                onTriggerRef.current(cleaned);
              }
            }
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            setError('Microphone permission denied. Allow mic access to use secret voice SOS.');
            setIsListening(false);
            cancelled = true;
          } else if (ev.error === 'network') {
            setError('Speech engine needs connectivity on some browsers (offline support varies by device).');
          }
        };

        rec.onend = () => {
          if (!cancelled) {
            window.setTimeout(() => {
              if (!cancelled) startRecognition();
            }, 350);
          } else {
            setIsListening(false);
          }
        };

        recognitionRef.current = rec;
        rec.start();
        setIsListening(true);
      } catch {
        setError('Could not start microphone listener. Tap the screen once and retry.');
        setIsListening(false);
      }
    };

    startRecognition();

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !cancelled && !wakeLockRef.current) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      if (wakeLockRef.current) {
        void wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setIsListening(false);
      setWakeLockActive(false);
    };
  }, [enabled, phrase, SpeechRecognitionCtor]);

  return {
    isSupported,
    isListening,
    wakeLockActive,
    lastTranscript,
    lastTestMatch,
    error,
  };
}
