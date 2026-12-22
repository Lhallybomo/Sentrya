import { useEffect, useState } from 'react';
import {
  ArrowRight,
  BedDouble,
  CarFront,
  Mic,
  Plane,
  ShieldCheck,
  Ship,
  TrainFront,
} from 'lucide-react';

import { SentryaLogo } from './SentryaLogo';

const WATCHTOWER_HERO = '/src/assets/images/sentrya_watchtower_hero_1797926764948.jpg';

const SLIDES = [
  {
    kicker: '01 · Nationwide Safety Intelligence',
    title: 'Know the road before you turn the key',
    subtitle:
      'Compare fastest, balanced, and safest paths across all 36 Nigerian states and FCT with live alerts, dusk risk boosts, and community verification.',
    accent: 'text-emerald-400',
    icon: ShieldCheck,
    stat: '36 States + FCT covered',
  },
  {
    kicker: '02 · Multi-Modal Travel',
    title: 'Road, Air, Train, and Sea side by side',
    subtitle:
      'Ask “Should I Travel?” to compare highway conditions against flights, NRC rail corridors, and coastal ferries before you commit.',
    accent: 'text-amber-400',
    icon: Plane,
    stat: '4 transport modes compared',
  },
  {
    kicker: '03 · Silent Protection & SOS',
    title: 'Voice-activated SOS and trip anomaly alerts',
    subtitle:
      'Set a secret voice phrase to trigger emergency check-ins hands-free, even offline, and get instant warnings if a driver leaves your planned route.',
    accent: 'text-sky-400',
    icon: Mic,
    stat: 'Offline-first PWA ready',
  },
  {
    kicker: '04 · Vetted Stays & Rides',
    title: 'Safe hotels and verified rides in one place',
    subtitle:
      'Browse perimeter-rated accommodations across Nigeria in Naira and track verified rides in Lagos, Abuja, and Port Harcourt.',
    accent: 'text-emerald-400',
    icon: BedDouble,
    stat: 'Live safety-scored listings',
  },
];

export function SentryaLogoMark({ size = 40 }: { size?: number }) {
  const logoSize = size >= 64 ? 'lg' : size >= 44 ? 'md' : 'sm';
  return <SentryaLogo size={logoSize} surface="white" />;
}

interface SplashProps {
  onFinish: () => void;
}

export function SplashScreen({ onFinish }: SplashProps) {
  useEffect(() => {
    const t = window.setTimeout(onFinish, 2000);
    return () => window.clearTimeout(t);
  }, [onFinish]);

  return (
    <button
      type="button"
      onClick={onFinish}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-slate-950 text-white px-6 cursor-pointer"
      aria-label="Enter Sentrya"
    >
      {/* Atmospheric bridge backdrop */}
      <img
        src={WATCHTOWER_HERO}
        alt=""
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-25 scale-105"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-slate-950/90 via-[#041411]/80 to-slate-950 carto-grid" />

      {/* Concentric Radar Sweep */}
      <div className="relative flex items-center justify-center">
        <div
          className="relative w-56 h-56 sm:w-64 sm:h-64 rounded-full border border-emerald-500/20 flex items-center justify-center"
          aria-hidden="true"
        >
          <div className="w-40 h-40 sm:w-44 sm:h-44 rounded-full border border-emerald-400/25 flex items-center justify-center">
            <div className="w-24 h-24 rounded-full border border-amber-400/30" />
          </div>
          <div
            className="absolute inset-0 rounded-full animate-radar-sweep"
            style={{
              background:
                'conic-gradient(from 0deg, transparent 0deg, transparent 290deg, rgba(16, 185, 129, 0.22) 345deg, rgba(245, 158, 11, 0.35) 360deg)',
            }}
          />
          <div className="relative z-10 animate-splash-rise">
            <SentryaLogoMark size={76} />
          </div>
        </div>
      </div>

      <div className="relative z-10 mt-6 text-center animate-splash-rise">
        <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
          Sentrya
        </h1>
        <p className="mt-2 text-sm text-slate-300">
          Nigeria Travel Intelligence · Real-Time Protection
        </p>
        <p className="mt-3 text-xs font-mono-tabular text-amber-300/90">
          9.0820° N · 8.6753° E
        </p>
        <span className="mt-6 inline-block text-xs text-slate-400">Tap anywhere to enter</span>
      </div>
    </button>
  );
}

interface OnboardingProps {
  onComplete: () => void;
}

export function OnboardingScreen({ onComplete }: OnboardingProps) {
  const [step, setStep] = useState(0);
  const slide = SLIDES[step] ?? SLIDES[0];
  const Icon = slide.icon;

  const isLast = step === SLIDES.length - 1;

  return (
    <div className="fixed inset-0 z-50 flex flex-col lg:flex-row bg-slate-950 text-white overflow-hidden">
      {/* Left cinematic architectural panel */}
      <div className="relative h-[42vh] lg:h-full lg:w-[56%] overflow-hidden bg-slate-900">
        <img
          src={WATCHTOWER_HERO}
          alt="Illuminated modern Nigerian highway bridge at twilight with warm amber light trails"
          referrerPolicy="no-referrer"
          className="h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/35 to-slate-950/25 lg:bg-gradient-to-r lg:from-slate-950/15 lg:via-transparent lg:to-slate-950" />

        <div className="absolute top-6 left-6 flex items-center">
          <SentryaLogo size="sm" surface="white" />
        </div>

        <div className="hidden lg:block absolute bottom-8 left-8 right-12 max-w-md space-y-1">
          <p className="text-xs font-mono-tabular text-amber-300">
            Nigeria · 36 States + FCT
          </p>
          <p className="text-sm text-slate-200/90 leading-relaxed">
            Built for daily commuters, interstate travelers, and fleet teams navigating corridors from Lagos to Maiduguri.
          </p>
        </div>
      </div>

      {/* Right clean editorial copy panel */}
      <div className="flex-1 flex flex-col justify-between p-6 sm:p-10 lg:p-14 bg-slate-950 carto-grid">
        <div className="flex items-center justify-between">
          <span className="text-xs font-mono-tabular text-slate-400">
            {slide.kicker}
          </span>
          <button
            type="button"
            onClick={onComplete}
            className="text-sm font-medium text-slate-400 hover:text-white transition-colors min-h-[40px] px-3 whitespace-nowrap"
          >
            Skip
          </button>
        </div>

        <div className="max-w-md space-y-5">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-slate-900 border border-slate-800">
            <Icon className={`w-7 h-7 ${slide.accent}`} />
          </div>

          {step === 1 && (
            <div className="flex items-center gap-4 text-slate-300 text-xs">
              <span className="flex items-center gap-1.5"><CarFront className="w-4 h-4 text-amber-400" /> Road</span>
              <span className="flex items-center gap-1.5"><Plane className="w-4 h-4 text-sky-400" /> Air</span>
              <span className="flex items-center gap-1.5"><TrainFront className="w-4 h-4 text-emerald-400" /> Train</span>
              <span className="flex items-center gap-1.5"><Ship className="w-4 h-4 text-indigo-400" /> Sea</span>
            </div>
          )}

          <h2
            className="font-display text-3xl sm:text-4xl font-bold tracking-tight leading-[1.12] text-white"
            style={{ textWrap: 'balance' }}
          >
            {slide.title}
          </h2>
          <p className="text-sm sm:text-base leading-relaxed text-slate-300">
            {slide.subtitle}
          </p>
          <p className="text-xs font-mono-tabular text-emerald-400 pt-1">
            {slide.stat}
          </p>
        </div>

        <div className="pt-8 flex items-center justify-between gap-4 border-t border-slate-800/80">
          <div className="flex items-center gap-2" role="tablist" aria-label="Onboarding slides">
            {SLIDES.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`Slide ${idx + 1}`}
                className={`h-2 rounded-full transition-all ${
                  idx === step ? 'w-8 bg-amber-400' : 'w-2 bg-slate-700 hover:bg-slate-600'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => (isLast ? onComplete() : setStep((s) => s + 1))}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm px-6 min-h-[46px] transition-colors whitespace-nowrap active:scale-[0.98]"
          >
            {isLast ? 'Enter Sentrya' : 'Next'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
