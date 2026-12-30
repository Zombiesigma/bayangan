import { useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { Eye, EyeOff, Loader2, LogIn, UserPlus, AlertCircle } from 'lucide-react';
import { auth, googleProvider } from '../firebase/config';
import { ensureUserProfile, getFirebaseErrorMessage } from '../firebase/database';
import { AVATAR_COLORS } from '../types/game';
import { BayangLogo } from './Logo';
import { playClick, playError } from '../utils/audio';

interface AuthScreenProps {
  onAuthenticated: () => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [avatarColor, setAvatarColor] = useState<string>(AVATAR_COLORS[0]);
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    playClick();

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setError('Email dan kata sandi wajib diisi.');
      playError();
      return;
    }

    if (mode === 'register') {
      if (displayName.trim().length < 2) {
        setError('Nama panggilan minimal 2 karakter.');
        playError();
        return;
      }
      if (password.length < 6) {
        setError('Kata sandi minimal 6 karakter.');
        playError();
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi tidak cocok.');
        playError();
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: displayName.trim() });
        await ensureUserProfile({
          uid: cred.user.uid,
          email: cleanEmail,
          displayName: displayName.trim(),
          avatarColor,
        });
      } else {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        await ensureUserProfile({
          uid: cred.user.uid,
          email: cred.user.email || cleanEmail,
          displayName: cred.user.displayName || undefined,
        });
      }
      onAuthenticated();
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    playClick();
    setSubmitting(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile({
        uid: cred.user.uid,
        email: cred.user.email || '',
        displayName: cred.user.displayName || undefined,
      });
      onAuthenticated();
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center px-4 py-8 sm:px-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Desktop brand panel */}
        <div className="hidden lg:flex lg:col-span-6 flex-col justify-center pr-6">
          <BayangLogo size={48} wordmarkClassName="text-3xl" />
          <h1 className="mt-8 font-display text-4xl font-bold leading-tight text-slate-900 dark:text-white text-balance">
            Setiap akun menyimpan riwayat dan statistiknya sendiri.
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-md">
            Masuk untuk menyinkronkan profil pemain, pasangan kata kustom, pengaturan, dan ruang permainan online secara langsung ke akun pribadimu.
          </p>
          <div className="mt-8 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span>Data terpisah per akun</span>
            <span aria-hidden="true">·</span>
            <span>Sinkronisasi realtime</span>
            <span aria-hidden="true">·</span>
            <span>3–20 pemain</span>
          </div>
        </div>

        {/* Auth card */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto">
          <div className="lg:hidden flex justify-center mb-6">
            <BayangLogo size={40} wordmarkClassName="text-2xl" />
          </div>

          <div className="rounded-2xl bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-xl shadow-black/15">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 mb-6">
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setMode('login');
                  setError(null);
                }}
                className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setMode('register');
                  setError(null);
                }}
                className={`min-h-[44px] rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Daftar Akun
              </button>
            </div>

            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              {mode === 'login' ? 'Selamat datang kembali' : 'Buat akun pemain baru'}
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {mode === 'login'
                ? 'Masuk untuk mengakses data permainan pribadimu.'
                : 'Semua permainan dan riwayat akan tersimpan di ID akunmu.'}
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label
                      htmlFor="auth-name"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                    >
                      Nama panggilan
                    </label>
                    <input
                      id="auth-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Contoh: Raka Pratama"
                      maxLength={32}
                      required
                      className="w-full min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                    />
                  </div>

                  <div>
                    <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                      Warna identitas avatar
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {AVATAR_COLORS.slice(0, 8).map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Pilih warna ${c}`}
                          onClick={() => {
                            playClick();
                            setAvatarColor(c);
                          }}
                          className={`w-8 h-8 rounded-full transition-transform ${
                            avatarColor === c
                              ? 'scale-110 ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#111827] ring-[#3B82F6]'
                              : 'opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  required
                  className="w-full min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                />
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                >
                  Kata sandi
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    required
                    className="w-full min-h-[46px] pl-3.5 pr-12 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {mode === 'register' && (
                <div>
                  <label
                    htmlFor="auth-confirm"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Ulangi kata sandi
                  </label>
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ketik ulang kata sandi"
                    required
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.99] whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : mode === 'login' ? (
                  <LogIn className="w-4 h-4" />
                ) : (
                  <UserPlus className="w-4 h-4" />
                )}
                <span>{mode === 'login' ? 'Masuk ke Akun' : 'Daftar Sekarang'}</span>
              </button>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs text-slate-400">
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span>atau</span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={submitting}
              className="w-full min-h-[46px] rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-[#1E293B] dark:hover:bg-[#283548] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-medium text-sm flex items-center justify-center gap-2.5 transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              <span>Lanjutkan dengan Google</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
