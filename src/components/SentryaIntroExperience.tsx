import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Pause, Play } from 'lucide-react';
import { SentryaLogo } from './SentryaLogo';

interface SentryaIntroExperienceProps {
  onComplete: () => void;
}

const CHAPTER_DURATION_MS = 3000;
const CHAPTER_COUNT = 5;
const TOTAL_DURATION_MS = CHAPTER_DURATION_MS * CHAPTER_COUNT;
const EXIT_FADE_MS = 520;

const CHAPTER_IMAGES = [
  {
    src: '/src/assets/images/intro_welcome_journey_1797933390198.jpg',
    alt: 'Confident traveler walking across a modern city plaza at twilight',
    position: 'center 25%',
  },
  {
    src: '/src/assets/images/intro_along_commute_1797933388350.jpg',
    alt: 'Shared urban commuters moving along an illuminated avenue at dusk',
    position: 'center center',
  },
  {
    src: '/src/assets/images/intro_evolution_night_1797933390114.jpg',
    alt: 'Illuminated city bridge spanning dark water with warm orange roadway lights',
    position: 'center center',
  },
  {
    src: '/src/assets/images/intro_problem_connection_1797933390692.jpg',
    alt: 'Passenger staying calmly connected on her phone during an evening journey',
    position: '65% 28%',
  },
  {
    src: '/src/assets/images/intro_who_we_are_1797933390047.jpg',
    alt: 'Modern software engineering workspace overlooking a twilight skyline',
    position: 'center center',
  },
] as const;

const CHALLENGES = [
  'Unmonitored journeys',
  'Families unable to confirm loved ones’ safety',
  'Limited emergency awareness and assistance',
  'Unsafe travel environments',
  'Lack of accessible community safety information',
] as const;

const CHAPTER_LABELS = [
  'Welcome',
  'Along',
  'Evolution',
  'Purpose',
  'Who We Are',
] as const;

export function SentryaIntroExperience({ onComplete }: SentryaIntroExperienceProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  );
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  const elapsedRef = useRef(0);
  const lastFrameRef = useRef<number | null>(null);
  const exitingRef = useRef(false);
  const exitTimerRef = useRef<number | null>(null);

  const chapterIndex = Math.min(
    CHAPTER_COUNT - 1,
    Math.floor(elapsedMs / CHAPTER_DURATION_MS),
  );

  const triggerExit = useCallback(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;
    setIsExiting(true);
    const delay = reducedMotion ? 160 : EXIT_FADE_MS;
    exitTimerRef.current = window.setTimeout(() => {
      onComplete();
    }, delay);
  }, [onComplete, reducedMotion]);

  // Listen to OS reduced-motion preference changes
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handleChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  // Clean up exit timer on unmount
  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  // Preload all 5 story images for zero-flash crossfades
  useEffect(() => {
    CHAPTER_IMAGES.forEach((img) => {
      const pre = new Image();
      pre.src = img.src;
    });
  }, []);

  // Smooth 15-second timeline clock
  useEffect(() => {
    if (isPaused || isExiting) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const step = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      // Cap frame delta so returning from a backgrounded tab never skips abruptly
      const delta = Math.min(120, Math.max(0, now - lastFrameRef.current));
      lastFrameRef.current = now;

      const next = Math.min(TOTAL_DURATION_MS, elapsedRef.current + delta);
      elapsedRef.current = next;
      setElapsedMs(next);

      if (next >= TOTAL_DURATION_MS) {
        triggerExit();
        return;
      }
      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPaused, isExiting, triggerExit]);

  const jumpToChapter = (idx: number) => {
    const clamped = Math.max(0, Math.min(CHAPTER_COUNT - 1, idx));
    const nextMs = clamped * CHAPTER_DURATION_MS;
    elapsedRef.current = nextMs;
    lastFrameRef.current = null;
    setElapsedMs(nextMs);
  };

  const handleNextOrEnter = () => {
    if (chapterIndex >= CHAPTER_COUNT - 1) {
      triggerExit();
    } else {
      jumpToChapter(chapterIndex + 1);
    }
  };

  // Allow keyboard Escape to skip cleanly and ArrowRight/Left to navigate chapters
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        triggerExit();
      } else if (e.key === 'ArrowRight') {
        if (chapterIndex >= CHAPTER_COUNT - 1) triggerExit();
        else jumpToChapter(chapterIndex + 1);
      } else if (e.key === 'ArrowLeft' && chapterIndex > 0) {
        jumpToChapter(chapterIndex - 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [chapterIndex, triggerExit]);

  const isLastChapter = chapterIndex === CHAPTER_COUNT - 1;
  const secondsElapsed = Math.min(15, Math.floor(elapsedMs / 1000) + 1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to SENTRYA introduction"
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-hidden bg-[#050E22] text-white transition-all ${
        isExiting
          ? reducedMotion
            ? 'opacity-0 duration-150 pointer-events-none'
            : 'opacity-0 scale-[1.015] duration-500 ease-out pointer-events-none'
          : 'opacity-100 scale-100 duration-300'
      }`}
    >
      {/* Layered Background Photographs with Crossfade & Subtle Motion */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,#102554_0%,#071430_45%,#040A1A_100%)]" aria-hidden="true">
        {CHAPTER_IMAGES.map((img, idx) => {
          const isActive = idx === chapterIndex;
          const isFailed = failedImages[idx];
          if (isFailed) return null;
          return (
            <img
              key={img.src}
              src={img.src}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setFailedImages((prev) => ({ ...prev, [idx]: true }))}
              style={{ objectPosition: img.position }}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity ease-out ${
                reducedMotion ? 'duration-300' : 'duration-1000'
              } ${
                isActive
                  ? reducedMotion
                    ? 'opacity-50'
                    : 'opacity-55 animate-intro-ken-burns'
                  : 'opacity-0'
              }`}
            />
          );
        })}

        {/* Measured Navy Gradient Overlays for High-Contrast Readability */}
        <div className="absolute inset-0 bg-gradient-to-t from-[#040B1A] via-[#06122B]/80 to-[#040B1A]/75" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#040B1A]/92 via-[#06122B]/65 to-[#040B1A]/25" />
        {/* Subtle Warm Orange Atmospheric Edge Glow */}
        <div
          className="absolute -bottom-32 -right-32 h-96 w-96 rounded-full opacity-25 blur-3xl pointer-events-none"
          style={{ background: 'radial-gradient(circle, #F97316 0%, transparent 70%)' }}
        />
      </div>

      {/* Top Chrome: Brand Wordmark & Skip Introduction */}
      <header className="relative z-10 flex items-center justify-between gap-4 px-5 sm:px-8 lg:px-14 pt-6 sm:pt-8">
        <div className="flex items-center min-w-0">
          <SentryaLogo size="sm" surface="white" />
        </div>

        <button
          type="button"
          onClick={triggerExit}
          className="min-h-[42px] px-5 rounded-full border border-white/25 bg-white/8 hover:bg-white/15 text-sm font-semibold text-white backdrop-blur-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
        >
          Skip Introduction
        </button>
      </header>

      {/* Center / Main Storytelling Stage */}
      <main className="relative z-10 flex-1 flex flex-col justify-end lg:justify-center px-5 sm:px-8 lg:px-14 py-6 sm:py-10 overflow-y-auto">
        <div className="w-full max-w-6xl mx-auto">
          <div
            key={chapterIndex}
            className={`max-w-3xl space-y-5 sm:space-y-6 ${
              reducedMotion ? '' : 'animate-intro-copy-enter'
            }`}
          >
            {/* Chapter 1: 0–3s Welcome to SENTRYA */}
            {chapterIndex === 0 && (
              <>
                <div className="flex items-center gap-4">
                  <SentryaLogo size="lg" surface="white" />
                  <div className="hidden sm:block h-px flex-1 max-w-[100px] bg-gradient-to-r from-orange-500 to-transparent" />
                </div>
                <p className="text-sm font-semibold tracking-wide text-orange-400">
                  01 · Welcome to SENTRYA
                </p>
                <h1
                  className="font-display text-[clamp(2.25rem,5.2vw,4.25rem)] font-extrabold leading-[1.06] tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  Your Safety. Every Journey. Every Day.
                </h1>
                <p className="max-w-xl text-base sm:text-lg leading-relaxed text-slate-200">
                  A personal safety platform designed to help you stay informed, connected, and
                  better prepared throughout every journey.
                </p>
              </>
            )}

            {/* Chapter 2: 3–6s The Beginning — Along */}
            {chapterIndex === 1 && (
              <>
                <p className="text-sm font-semibold tracking-wide text-orange-400">
                  02 · The Beginning
                </p>
                <h1
                  className="font-display text-[clamp(2.2rem,5vw,4rem)] font-extrabold leading-[1.08] tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  It began as Along.
                </h1>
                <p className="max-w-xl text-base sm:text-lg leading-relaxed text-slate-200">
                  Along started as an affordable shared-direction transportation concept—connecting
                  passengers with drivers already heading the same way.
                </p>
                <p className="text-sm text-slate-300/90 tracking-wide pt-1">
                  Shared direction · Everyday affordability · Accessible mobility
                </p>
              </>
            )}

            {/* Chapter 3: 6–9s The Evolution — SENTRYA */}
            {chapterIndex === 2 && (
              <>
                <p className="text-sm font-semibold tracking-wide text-orange-400">
                  03 · The Evolution
                </p>
                <div className="flex items-center gap-3 text-base sm:text-lg font-display font-bold">
                  <span className="text-slate-400">Along</span>
                  <ArrowRight className="w-5 h-5 text-orange-500 shrink-0" aria-hidden="true" />
                  <span className="text-white">SENTRYA</span>
                </div>
                <h1
                  className="font-display text-[clamp(2.15rem,4.8vw,3.9rem)] font-extrabold leading-[1.08] tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  People needed more than transportation.
                </h1>
                <p className="max-w-xl text-base sm:text-lg leading-relaxed text-slate-200">
                  Building Along revealed a bigger reality: getting from place to place is only
                  half the story. People need safety, awareness, and dependable support throughout
                  the entire journey.
                </p>
              </>
            )}

            {/* Chapter 4: 9–12s The Problem and Our Solution */}
            {chapterIndex === 3 && (
              <>
                <p className="text-sm font-semibold tracking-wide text-orange-400">
                  04 · The Problem and Our Solution
                </p>
                <h1
                  className="font-display text-[clamp(2rem,4.4vw,3.5rem)] font-extrabold leading-[1.09] tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  Closing the safety gaps on everyday journeys.
                </h1>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-2.5 pt-1 max-w-2xl text-sm sm:text-base text-slate-100">
                  {CHALLENGES.map((item, idx) => (
                    <li
                      key={item}
                      className="flex items-baseline gap-2.5 border-b border-white/12 pb-2"
                    >
                      <span className="font-mono-tabular text-xs text-orange-400 shrink-0">
                        0{idx + 1}
                      </span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <p className="max-w-2xl text-sm sm:text-base leading-relaxed text-slate-200 pt-1">
                  SENTRYA brings personal safety, intelligent journey monitoring, emergency support,
                  and community safety awareness together in one place.
                </p>
              </>
            )}

            {/* Chapter 5: 12–15s Who We Are, Mission & Vision */}
            {chapterIndex === 4 && (
              <>
                <p className="text-sm font-semibold tracking-wide text-orange-400">
                  05 · Who We Are
                </p>
                <h1
                  className="font-display text-[clamp(2.1rem,4.6vw,3.75rem)] font-extrabold leading-[1.08] tracking-tight text-white"
                  style={{ textWrap: 'balance' }}
                >
                  Built for safer everyday journeys.
                </h1>
                <p className="max-w-2xl text-base sm:text-lg leading-relaxed text-slate-200">
                  SENTRYA is a personal safety technology initiative founded by{' '}
                  <span className="font-semibold text-white">Bomote Olali</span>, a software
                  developer and cybersecurity student passionate about using technology to solve
                  real-world problems.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-8 pt-2 max-w-2xl border-t border-white/15">
                  <div className="space-y-1.5 pt-3">
                    <p className="text-xs font-semibold tracking-wide text-orange-400">
                      Mission
                    </p>
                    <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
                      Make everyday journeys safer through practical, accessible technology.
                    </p>
                  </div>
                  <div className="space-y-1.5 pt-3">
                    <p className="text-xs font-semibold tracking-wide text-orange-400">
                      Vision
                    </p>
                    <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
                      A future where everyone can travel informed, connected, and confident.
                    </p>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </main>

      {/* Bottom Controls: 5-Segment Progress Indicator & Primary Action */}
      <footer className="relative z-10 px-5 sm:px-8 lg:px-14 pb-6 sm:pb-9 pt-4">
        <div className="w-full max-w-6xl mx-auto space-y-4">
          {/* 5-Segment Progress Bar */}
          <div
            className="grid grid-cols-5 gap-2 sm:gap-3"
            role="tablist"
            aria-label="Introduction story chapters"
          >
            {CHAPTER_LABELS.map((label, idx) => {
              const chapterStart = idx * CHAPTER_DURATION_MS;
              const pct =
                elapsedMs <= chapterStart
                  ? 0
                  : elapsedMs >= chapterStart + CHAPTER_DURATION_MS
                    ? 100
                    : ((elapsedMs - chapterStart) / CHAPTER_DURATION_MS) * 100;
              const isActive = idx === chapterIndex;

              return (
                <button
                  key={label}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Chapter ${idx + 1}: ${label}`}
                  onClick={() => jumpToChapter(idx)}
                  className="group flex flex-col gap-2 text-left py-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400 rounded-sm"
                >
                  <div className="h-1 w-full rounded-full bg-white/20 overflow-hidden">
                    <div
                      className="h-full w-full origin-left rounded-full bg-orange-500 transition-transform duration-75 ease-linear"
                      style={{ transform: `scaleX(${pct / 100})` }}
                    />
                  </div>
                  <span
                    className={`hidden sm:block text-xs font-medium truncate transition-colors ${
                      isActive ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Action Row */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsPaused((p) => !p)}
                aria-label={isPaused ? 'Resume introduction' : 'Pause introduction'}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-white/20 bg-white/8 hover:bg-white/15 text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-400"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
              </button>
              <span className="text-xs font-mono-tabular text-slate-300">
                {chapterIndex + 1} / {CHAPTER_COUNT}
                <span aria-hidden="true" className="mx-2 text-slate-500">
                  ·
                </span>
                {secondsElapsed}s / 15s
              </span>
            </div>

            <button
              type="button"
              onClick={handleNextOrEnter}
              className="min-h-[46px] px-6 sm:px-7 rounded-full bg-orange-500 hover:bg-orange-400 active:scale-[0.98] text-slate-950 font-bold text-sm inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-orange-950/40 transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-300"
            >
              <span>{isLastChapter ? 'Enter SENTRYA' : 'Continue'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
