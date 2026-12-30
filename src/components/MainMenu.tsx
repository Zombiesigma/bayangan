import {
  BarChart3,
  BookOpen,
  Compass,
  FolderOpen,
  Info,
  LogOut,
  Play,
  RotateCcw,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getFavoriteRole, getModeDisplayName } from '../engine/gameEngine';
import type { AppScreen, GameSession, UserProfile } from '../types/game';
import { BayangLogo } from './Logo';
import { playClick } from '../utils/audio';

interface MainMenuProps {
  profile: UserProfile;
  activeSession: GameSession | null;
  totalWordPairs: number;
  customWallpaperUrl?: string | null;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onNavigate: (screen: AppScreen) => void;
  onResumeActive: () => void;
  onDiscardActive: () => void;
  onLogout: () => void;
}

export function MainMenu({
  profile,
  activeSession,
  totalWordPairs,
  customWallpaperUrl,
  soundEnabled,
  onToggleSound,
  onNavigate,
  onResumeActive,
  onDiscardActive,
  onLogout,
}: MainMenuProps) {
  const winRate =
    profile.stats.totalGames > 0
      ? Math.round((profile.stats.wins / profile.stats.totalGames) * 100)
      : 0;
  const favRole = getFavoriteRole(profile.stats);

  const navItems: Array<{
    screen: AppScreen;
    label: string;
    desc: string;
    icon: typeof BookOpen;
  }> = [
    {
      screen: 'HOW_TO_PLAY',
      label: 'Cara Bermain',
      desc: 'Aturan peran, diskusi, dan voting',
      icon: BookOpen,
    },
    {
      screen: 'GAME_MODES',
      label: 'Mode Permainan',
      desc: 'Klasik, Undercover, Mr. White, Chaos, Kustom',
      icon: Compass,
    },
    {
      screen: 'CATEGORIES',
      label: 'Kategori & Kata',
      desc: `${totalWordPairs} pasangan kata · tambah kata kustom`,
      icon: FolderOpen,
    },
    {
      screen: 'STATISTICS',
      label: 'Statistik & Riwayat',
      desc: 'Profil pemain, papan skor, dan arsip laga',
      icon: BarChart3,
    },
    {
      screen: 'STUDIO_AI',
      label: 'Studio Tema & Audio',
      desc: 'Buat poster 1K–4K & musik latar',
      icon: Sparkles,
    },
    {
      screen: 'SETTINGS',
      label: 'Pengaturan',
      desc: 'Suara, getar, tema, dan timer default',
      icon: Settings,
    },
    {
      screen: 'ABOUT',
      label: 'Tentang Game',
      desc: 'Informasi aplikasi dan keamanan data',
      icon: Info,
    },
  ];

  return (
    <div className="min-h-[100dvh] w-full flex flex-col relative">
      {customWallpaperUrl && (
        <div className="pointer-events-none fixed inset-0 -z-10" aria-hidden="true">
          <img
            src={customWallpaperUrl}
            alt="Latar kustom"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover opacity-25"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#F4F6FA]/70 via-[#F4F6FA]/85 to-[#F4F6FA] dark:from-[#0B0F17]/65 dark:via-[#0B0F17]/82 dark:to-[#0B0F17]" />
        </div>
      )}

      {/* Clean single-row top bar */}
      <header className="sticky top-0 z-20 w-full bg-[#F4F6FA]/85 dark:bg-[#0B0F17]/85 border-b border-slate-200/70 dark:border-slate-800/60 pt-safe">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3">
          <BayangLogo size={32} wordmarkClassName="text-base sm:text-lg" />
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              data-silent="true"
              onClick={onToggleSound}
              aria-label={soundEnabled ? 'Matikan efek suara' : 'Aktifkan efek suara'}
              title={soundEnabled ? 'Suara aktif' : 'Suara mati'}
              className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center transition-colors ${
                soundEnabled
                  ? 'text-[#3B82F6] dark:text-[#60A5FA] hover:bg-[#3B82F6]/10'
                  : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800/80'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                playClick();
                onNavigate('SETTINGS');
              }}
              aria-label="Pengaturan"
              className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/80 transition-colors"
            >
              <Settings className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => {
                playClick();
                onLogout();
              }}
              className="min-h-[44px] px-2.5 sm:px-3 rounded-xl flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>
      </header>

      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-8 pb-16 flex-1">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-start">
          {/* Left hero & primary CTAs */}
          <div className="lg:col-span-7 flex flex-col gap-6">
            <div className="py-4 sm:py-8">
              <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08] text-balance">
                Temukan penyamar sebelum mereka menemukanmu.
              </h1>
              <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                Satu kata rahasia untuk Warga, kata serupa untuk Undercover, dan tanpa kata untuk Mr. White. Mainkan langsung di satu ponsel atau buat ruang online realtime.
              </p>

              <div className="mt-7 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onNavigate('SETUP');
                  }}
                  className="min-h-[52px] px-7 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors active:scale-[0.99] whitespace-nowrap"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>Main Sekarang</span>
                  <span className="hidden sm:inline text-xs font-normal text-blue-100">· 1 Ponsel</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onNavigate('ONLINE');
                  }}
                  className="min-h-[52px] px-6 rounded-xl bg-white dark:bg-[#111827] hover:bg-slate-50 dark:hover:bg-[#182235] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors active:scale-[0.99] whitespace-nowrap"
                >
                  <Smartphone className="w-4 h-4 text-[#8B5CF6]" />
                  <span>Ruang Online</span>
                </button>
              </div>
            </div>

            {/* Active game resume banner (saved in Firebase RTDB) */}
            {activeSession && activeSession.currentPhase !== 'GAME_OVER' && (
              <div className="rounded-2xl bg-white/95 dark:bg-[#111827]/95 border border-[#3B82F6]/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#3B82F6] dark:text-[#60A5FA]">
                    Permainan tersimpan
                  </p>
                  <p className="mt-1 font-display font-semibold text-base text-slate-900 dark:text-white truncate">
                    Mode {getModeDisplayName(activeSession.gameMode)} · {activeSession.players.length} pemain
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Ronde {activeSession.currentRound} · Fase {activeSession.currentPhase.replace('_', ' ')}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      playClick();
                      onResumeActive();
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Lanjutkan</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Hapus sesi aktif"
                    onClick={() => {
                      playClick();
                      onDiscardActive();
                    }}
                    className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 text-slate-500 hover:text-rose-500 flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Real account profile summary */}
            <div className="rounded-2xl bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
              <div className="flex items-center gap-4">
                <div
                  className="w-12 h-12 rounded-2xl flex items-center justify-center text-white font-display font-bold text-lg shrink-0"
                  style={{ backgroundColor: profile.avatarColor }}
                >
                  {profile.displayName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white truncate">
                    {profile.displayName}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {profile.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onNavigate('STATISTICS');
                  }}
                  className="min-h-[40px] px-3 text-xs font-medium text-[#3B82F6] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0"
                >
                  Detail
                </button>
              </div>

              <div className="mt-5 pt-5 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-2 sm:gap-4">
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">Total Main</p>
                  <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {profile.stats.totalGames}
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">Menang</p>
                  <p className="mt-1 font-mono text-lg sm:text-xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {profile.stats.wins}{' '}
                    <span className="text-[11px] sm:text-xs font-normal text-slate-500">({winRate}%)</span>
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">Favorit</p>
                  <p className="mt-1 text-xs sm:text-base font-semibold text-slate-900 dark:text-white truncate">
                    {favRole}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right menu list */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-white/95 dark:bg-[#111827]/95 border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Menu Permainan
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Users className="w-3.5 h-3.5" />
                  3–20
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.screen}
                      type="button"
                      onClick={() => {
                        playClick();
                        onNavigate(item.screen);
                      }}
                      className="w-full min-h-[60px] px-5 py-3 flex items-center gap-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors active:bg-slate-100 dark:active:bg-slate-800"
                    >
                      <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 flex items-center justify-center text-slate-600 dark:text-[#60A5FA] shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {item.label}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {item.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
