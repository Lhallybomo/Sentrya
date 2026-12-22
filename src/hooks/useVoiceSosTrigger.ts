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

interface UseVoiceSosTriggerOptions {
  enabled: boolean;
  phrase: string;
  onTrigger: (matchedTranscript: string) => void;
}

export function useVoiceSosTrigger({ enabled, phrase, onTrigger }: UseVoiceSosTriggerOptions) {
  const [isListening, setIsListening] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [lastTranscript, setLastTranscript] = useState('');
  const [error, setError] = useState<string | null>(null);

  const onTriggerRef = useRef(onTrigger);
  const phraseRef = useRef(phrase);
  const lastTriggerAtRef = useRef(0);
  const rollingTranscriptRef = useRef('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);

  useEffect(() => {
    onTriggerRef.current = onTrigger;
    phraseRef.current = phrase;
  }, [onTrigger, phrase]);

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
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            chunk += ` ${ev.results[i][0]?.transcript ?? ''}`;
          }
          const cleaned = chunk.trim().toLowerCase();
          if (!cleaned) return;
          const combined = `${rollingTranscriptRef.current} ${cleaned}`.trim().slice(-240);
          rollingTranscriptRef.current = combined;
          setLastTranscript(cleaned.slice(-80));

          const target = phraseRef.current.trim().toLowerCase();
          if (target.length >= 2 && (cleaned.includes(target) || combined.includes(target))) {
            const now = Date.now();
            if (now - lastTriggerAtRef.current > 5000) {
              lastTriggerAtRef.current = now;
              rollingTranscriptRef.current = '';
              onTriggerRef.current(cleaned);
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
    error,
  };
}
