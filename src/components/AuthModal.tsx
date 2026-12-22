import { useState } from 'react';
import type { User } from 'firebase/auth';
import { CarFront, LogOut, RotateCcw, Trash2, UserRound, X } from 'lucide-react';
import { SentryaLogo } from './SentryaLogo';
import { logOut, signInWithGoogle } from '../lib/firebase';
import type { DriverProfile, UserProfile } from '../types';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  firebaseUser: User | null;
  profile: UserProfile | null;
  driver: DriverProfile | null;
  onSignedIn: (preferredRole: 'passenger' | 'driver') => void;
  onRemoveFavoriteRoute: (id: string) => void;
  onOpenDriverSetup: () => void;
  onReplayIntro?: () => void;
}

export function AuthModal({
  isOpen,
  onClose,
  firebaseUser,
  profile,
  driver,
  onSignedIn,
  onRemoveFavoriteRoute,
  onOpenDriverSetup,
  onReplayIntro,
}: AuthModalProps) {
  const [roleTab, setRoleTab] = useState<'passenger' | 'driver'>('passenger');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setBusy(true);
    setError(null);
    try {
      await signInWithGoogle();
      onSignedIn(roleTab);
      onClose();
    } catch (err) {
      console.error('Sign in failed:', err);
      setError('Sign-in was cancelled or blocked. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <SentryaLogo size="xs" />
            <h2 className="text-sm font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {firebaseUser ? 'Account' : 'Sign In'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {!firebaseUser ? (
            <>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setRoleTab('passenger')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    roleTab === 'passenger'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <UserRound className="w-4 h-4" />
                  Passenger
                </button>
                <button
                  type="button"
                  onClick={() => setRoleTab('driver')}
                  className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                    roleTab === 'driver'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <CarFront className="w-4 h-4" />
                  Driver
                </button>
              </div>

              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                  {roleTab === 'passenger'
                    ? 'Book safe rides & save routes'
                    : 'Drive with Sentrya in Nigeria'}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {roleTab === 'passenger'
                    ? 'Sign in with Google to book verified rides in Lagos, Abuja, and Port Harcourt, save favorite corridors, and track trips live.'
                    : 'Sign in with Google to register your vehicle and license for Lagos, Abuja, or Port Harcourt and start earning.'}
                </p>
              </div>

              {error && (
                <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 rounded-xl px-3.5 py-2.5">
                  {error}
                </p>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2.5 shadow-sm transition-colors"
              >
                {busy ? 'Opening Google Sign-In…' : 'Continue with Google'}
              </button>
            </>
          ) : (
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                {firebaseUser.photoURL ? (
                  <img
                    src={firebaseUser.photoURL}
                    alt={firebaseUser.displayName || 'Profile'}
                    referrerPolicy="no-referrer"
                    className="w-12 h-12 rounded-full object-cover border border-slate-200 dark:border-slate-700"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-emerald-600 text-white font-bold flex items-center justify-center">
                    {(firebaseUser.displayName || firebaseUser.email || 'A').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-bold text-slate-900 dark:text-white truncate">
                    {profile?.fullName || firebaseUser.displayName || 'Traveler'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {firebaseUser.email} · {driver ? `Driver (${driver.serviceCity})` : 'Passenger'}
                  </p>
                </div>
              </div>

              {!driver && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDriverSetup();
                  }}
                  className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center gap-2"
                >
                  <CarFront className="w-4 h-4 text-emerald-500" />
                  Register as Driver
                </button>
              )}

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Saved Favorite Routes
                </h3>
                {profile?.favoriteRoutes?.length ? (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800 border-t border-b border-slate-100 dark:border-slate-800">
                    {profile.favoriteRoutes.map((rt) => (
                      <li key={rt.id} className="flex items-center justify-between gap-2 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                            {rt.origin} → {rt.destination}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                            {rt.mode}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRemoveFavoriteRoute(rt.id)}
                          aria-label="Remove saved route"
                          className="p-2 text-slate-400 hover:text-rose-500"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No saved routes yet. Save a corridor from the Travel tab.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-semibold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          )}

          {onReplayIntro && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex justify-center">
              <button
                type="button"
                onClick={onReplayIntro}
                className="min-h-[40px] px-4 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-orange-600 dark:hover:text-orange-400 hover:bg-slate-50 dark:hover:bg-slate-800/70 inline-flex items-center gap-1.5 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Replay Introduction
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
