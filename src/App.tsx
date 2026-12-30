import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { AlertCircle, Loader2, X } from 'lucide-react';
import { auth } from './firebase/config';
import {
  deleteCustomWord,
  deleteGameHistory,
  deleteSavedPlayer,
  ensureUserProfile,
  getFirebaseErrorMessage,
  markWordUsed,
  resetUserAllData,
  saveActiveSession,
  saveAppSettings,
  saveCustomWord,
  saveGameHistory,
  saveSavedPlayer,
  subscribeActiveSession,
  subscribeAppSettings,
  subscribeCustomWords,
  subscribeGameHistory,
  subscribeSavedPlayers,
  subscribeUsedWordIds,
  subscribeUserProfile,
  updateUserProfile,
} from './firebase/database';
import { getAllWordPairs } from './data/wordDatabase';
import { applyMatchToStats, createGameSession } from './engine/gameEngine';
import {
  DEFAULT_APP_SETTINGS,
  type AppScreen,
  type AppSettings,
  type GameHistoryRecord,
  type GameMode,
  type GameSession,
  type GameSettings,
  type Role,
  type SavedPlayer,
  type UserProfile,
  type WordPair,
} from './types/game';
import { configureFeedback, initAudioUnlock, playClick, playToggle } from './utils/audio';
import { Scene3DBackdrop } from './components/Scene3DBackdrop';
import { SplashScreen, OnboardingScreen } from './components/SplashAndOnboarding';
import { AuthScreen } from './components/AuthScreen';
import { MainMenu } from './components/MainMenu';
import { GameSetupScreen } from './components/GameSetupScreen';
import { PassAndPlayFlow } from './components/PassAndPlayFlow';
import { OnlineRoomScreen } from './components/OnlineRoomScreen';
import { StudioAIScreen } from './components/StudioAIScreen';
import {
  AboutScreen,
  CategoriesScreen,
  GameModesScreen,
  HowToPlayScreen,
  SettingsScreen,
  StatisticsScreen,
} from './components/SecondaryScreens';

class AppErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Terjadi kesalahan aplikasi.' };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] flex items-center justify-center p-6 bg-[#0B0F17] text-slate-100">
          <div className="max-w-md w-full rounded-2xl bg-[#111827] border border-slate-800 p-6 text-center space-y-4">
            <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
            <h1 className="font-display font-bold text-xl">Ups, terjadi kesalahan</h1>
            <p className="text-sm text-slate-400">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[46px] px-6 rounded-xl bg-[#3B82F6] text-white text-sm font-semibold"
            >
              Muat Ulang
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function BayangApp() {
  const [screen, setScreen] = useState<AppScreen>('SPLASH');
  const [splashDone, setSplashDone] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings>({ ...DEFAULT_APP_SETTINGS });
  const [savedPlayers, setSavedPlayers] = useState<SavedPlayer[]>([]);
  const [history, setHistory] = useState<GameHistoryRecord[]>([]);
  const [customWords, setCustomWords] = useState<WordPair[]>([]);
  const [usedWordIds, setUsedWordIds] = useState<string[]>([]);
  const [activeSession, setActiveSession] = useState<GameSession | null>(null);
  const [playingSession, setPlayingSession] = useState<GameSession | null>(null);

  const [setupInitialMode, setSetupInitialMode] = useState<GameMode>('CLASSIC');
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(() => {
    try {
      const code = new URLSearchParams(window.location.search).get('room');
      return code ? code.trim().toUpperCase() : null;
    } catch {
      return null;
    }
  });
  const [localWallpaperUrl, setLocalWallpaperUrl] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'error' | 'info'; message: string } | null>(null);
  const [lastCompletedId, setLastCompletedId] = useState<string | null>(null);

  const notify = useCallback((type: 'error' | 'info', message: string) => {
    setToast({ type, message });
    window.setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 5000);
  }, []);

  // Apply Tailwind v4 dark mode class to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', appSettings.theme === 'dark');
  }, [appSettings.theme]);

  // Apply audio & vibration preferences
  useEffect(() => {
    configureFeedback({
      sound: appSettings.soundEnabled,
      vibration: appSettings.vibrationEnabled,
    });
  }, [appSettings.soundEnabled, appSettings.vibrationEnabled]);

  // Unlock AudioContext on first user gesture and play tactile click on any button/switch
  useEffect(() => {
    const cleanupUnlock = initAudioUnlock();
    const handleDelegatedClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest(
        'button:not([disabled]), [role="switch"]:not([aria-disabled="true"]), a[href]',
      ) as HTMLElement | null;
      if (!interactive) return;
      if (interactive.dataset.silent === 'true') return;
      playClick();
    };
    document.addEventListener('click', handleDelegatedClick, { capture: true });
    return () => {
      cleanupUnlock();
      document.removeEventListener('click', handleDelegatedClick, { capture: true });
    };
  }, []);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (fbUser) {
        try {
          const p = await ensureUserProfile({
            uid: fbUser.uid,
            email: fbUser.email || '',
            displayName: fbUser.displayName || undefined,
          });
          setProfile(p);
        } catch (err) {
          notify('error', getFirebaseErrorMessage(err));
          setProfile({
            uid: fbUser.uid,
            email: fbUser.email || '',
            displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Pemain',
            avatarColor: '#3B82F6',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            stats: {
              totalGames: 0,
              wins: 0,
              losses: 0,
              civilianWins: 0,
              undercoverWins: 0,
              mrWhiteWins: 0,
            },
          });
        }
      } else {
        setProfile(null);
        setSavedPlayers([]);
        setHistory([]);
        setCustomWords([]);
        setUsedWordIds([]);
        setActiveSession(null);
        setPlayingSession(null);
        setAppSettings({ ...DEFAULT_APP_SETTINGS });
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, [notify]);

  // Subscribe to all user-scoped RTDB collections (strictly isolated by user.uid!)
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;

    const u1 = subscribeUserProfile(
      uid,
      (p) => {
        if (p) setProfile(p);
      },
      (err) => notify('error', getFirebaseErrorMessage(err)),
    );
    const u2 = subscribeAppSettings(uid, (s) => setAppSettings(s));
    const u3 = subscribeSavedPlayers(uid, (list) => setSavedPlayers(list));
    const u4 = subscribeGameHistory(uid, (list) => setHistory(list));
    const u5 = subscribeCustomWords(uid, (list) => setCustomWords(list));
    const u6 = subscribeUsedWordIds(uid, (ids) => setUsedWordIds(ids));
    const u7 = subscribeActiveSession(uid, (sess) => setActiveSession(sess));

    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
    };
  }, [user, notify]);

  // Transition cleanly after splash completes
  useEffect(() => {
    if (!splashDone || !authReady) return;
    if (!user) {
      if (screen !== 'AUTH') setScreen('AUTH');
      return;
    }
    if (screen === 'SPLASH' || screen === 'AUTH') {
      if (pendingRoomCode) {
        setScreen('ONLINE');
      } else if (!appSettings.onboardingCompleted) {
        setScreen('ONBOARDING');
      } else {
        setScreen('MENU');
      }
    }
  }, [splashDone, authReady, user, screen, appSettings.onboardingCompleted, pendingRoomCode]);

  const handleUpdateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setAppSettings((prev) => ({ ...prev, ...patch }));
      if (user) {
        void saveAppSettings(user.uid, patch).catch((err) =>
          notify('error', getFirebaseErrorMessage(err)),
        );
      }
    },
    [user, notify],
  );

  const handleOnboardingDone = useCallback(() => {
    handleUpdateSettings({ onboardingCompleted: true });
    setScreen(pendingRoomCode ? 'ONLINE' : 'MENU');
  }, [handleUpdateSettings, pendingRoomCode]);

  const handleLogout = useCallback(async () => {
    try {
      await signOut(auth);
      setLocalWallpaperUrl(null);
      setScreen('AUTH');
    } catch (err) {
      notify('error', getFirebaseErrorMessage(err));
    }
  }, [notify]);

  const handleStartPassAndPlay = useCallback(
    (params: {
      players: Array<{ id: string; savedPlayerId?: string; name: string; avatarColor: string }>;
      settings: GameSettings;
    }) => {
      if (!user) return;
      try {
        const session = createGameSession({
          players: params.players,
          settings: params.settings,
          usedWordIds,
          customWords,
        });
        setPlayingSession(session);
        setActiveSession(session);
        setLastCompletedId(null);
        setScreen('GAME');
        void saveActiveSession(user.uid, session).catch((err) =>
          notify('error', getFirebaseErrorMessage(err)),
        );
        void markWordUsed(user.uid, session.wordPairId).catch(() => {});
      } catch (err) {
        notify('error', err instanceof Error ? err.message : 'Gagal memulai permainan.');
      }
    },
    [user, usedWordIds, customWords, notify],
  );

  const handleUpdateGameSession = useCallback(
    (next: GameSession) => {
      setPlayingSession(next);
      setActiveSession(next.currentPhase === 'GAME_OVER' ? null : next);
      if (user) {
        void saveActiveSession(
          user.uid,
          next.currentPhase === 'GAME_OVER' ? null : next,
        ).catch(() => {});
      }
    },
    [user],
  );

  const handleCompletePassAndPlay = useCallback(
    (finished: GameSession) => {
      if (!user || !profile || !finished.winner) return;
      if (lastCompletedId === finished.id) return;
      setLastCompletedId(finished.id);

      const record: GameHistoryRecord = {
        id: finished.id,
        createdAt: finished.createdAt,
        endedAt: finished.endedAt || Date.now(),
        durationSec: Math.max(1, Math.round(((finished.endedAt || Date.now()) - finished.createdAt) / 1000)),
        totalRounds: finished.currentRound,
        gameMode: finished.gameMode,
        category: finished.category,
        civilianWord: finished.civilianWord,
        undercoverWord: finished.undercoverWord,
        winner: finished.winner,
        players: finished.players.map((p) => ({
          id: p.id,
          name: p.name,
          avatarColor: p.avatarColor,
          role: p.role,
          isAlive: p.isAlive,
          isWinner: finished.winner!.winnerIds.includes(p.id),
        })),
        votingHistory: finished.votingHistory,
      };

      void saveGameHistory(user.uid, record).catch((err) =>
        notify('error', getFirebaseErrorMessage(err)),
      );
      void saveActiveSession(user.uid, null).catch(() => {});

      // Update account owner's aggregate stats (if host played by matching name, use their role; otherwise track hosted win/first winner)
      const selfMatch =
        finished.players.find(
          (p) => p.name.trim().toLowerCase() === profile.displayName.trim().toLowerCase(),
        ) || finished.players[0];
      if (selfMatch) {
        const nextStats = applyMatchToStats(
          profile.stats,
          selfMatch.role,
          finished.winner.winnerIds.includes(selfMatch.id),
        );
        void updateUserProfile(user.uid, { stats: nextStats }).catch(() => {});
      }

      // Update individual saved players' stats in RTDB
      for (const gp of finished.players) {
        if (!gp.savedPlayerId) continue;
        const sp = savedPlayers.find((s) => s.id === gp.savedPlayerId);
        if (!sp) continue;
        const updatedSp: SavedPlayer = {
          ...sp,
          stats: applyMatchToStats(
            sp.stats,
            gp.role,
            finished.winner.winnerIds.includes(gp.id),
          ),
        };
        void saveSavedPlayer(user.uid, updatedSp).catch(() => {});
      }

      notify('info', 'Hasil permainan tersimpan ke riwayat akunmu.');
    },
    [user, profile, savedPlayers, lastCompletedId, notify],
  );

  const handleSaveOnlineHistory = useCallback(
    (record: GameHistoryRecord, myRole: Role, isWinner: boolean) => {
      if (!user || !profile) return;
      void saveGameHistory(user.uid, record).catch(() => {});
      const nextStats = applyMatchToStats(profile.stats, myRole, isWinner);
      void updateUserProfile(user.uid, { stats: nextStats }).catch(() => {});
      notify('info', 'Pertandingan online tersimpan ke akunmu.');
    },
    [user, profile, notify],
  );

  const handleResetAllData = useCallback(async () => {
    if (!user) return;
    try {
      await resetUserAllData(user.uid);
      setPlayingSession(null);
      setActiveSession(null);
      setLocalWallpaperUrl(null);
      notify('info', 'Seluruh data permainan akunmu telah direset.');
    } catch (err) {
      notify('error', getFirebaseErrorMessage(err));
    }
  }, [user, notify]);

  const handleToggleSoundQuick = useCallback(() => {
    const next = !appSettings.soundEnabled;
    // Update flag before playing confirmation sound so turning ON is heard immediately
    configureFeedback({ sound: next, vibration: appSettings.vibrationEnabled });
    if (next) playToggle(true);
    handleUpdateSettings({ soundEnabled: next });
  }, [appSettings.soundEnabled, appSettings.vibrationEnabled, handleUpdateSettings]);

  const show3DBackdrop =
    screen === 'SPLASH' || screen === 'AUTH' || screen === 'ONBOARDING' || screen === 'MENU';

  const wallpaperUrl = localWallpaperUrl || appSettings.customWallpaperUrl || null;
  const totalWordPairs = getAllWordPairs(customWords).length;

  return (
    <div className="min-h-[100dvh] w-full relative isolate flex flex-col">
      {show3DBackdrop && (
        <Scene3DBackdrop
          theme={appSettings.theme}
          intensity={appSettings.animationIntensity}
        />
      )}

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,460px)] rounded-xl border px-4 py-3 flex items-start gap-2.5 shadow-xl text-sm ${
            toast.type === 'error'
              ? 'bg-rose-950/95 border-rose-500/50 text-rose-100'
              : 'bg-[#111827]/95 border-[#3B82F6]/50 text-slate-100'
          }`}
        >
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            aria-label="Tutup notifikasi"
            onClick={() => setToast(null)}
            className="text-slate-300 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {screen === 'SPLASH' && <SplashScreen onFinish={() => setSplashDone(true)} />}

      {screen === 'SPLASH' && splashDone && !authReady && (
        <div className="fixed bottom-12 left-1/2 -translate-x-1/2 flex items-center gap-2 text-xs text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Menghubungkan akun...</span>
        </div>
      )}

      {screen === 'AUTH' && (
        <AuthScreen
          onAuthenticated={() => {
            if (pendingRoomCode) setScreen('ONLINE');
            else if (!appSettings.onboardingCompleted) setScreen('ONBOARDING');
            else setScreen('MENU');
          }}
        />
      )}

      {screen === 'ONBOARDING' && user && (
        <OnboardingScreen onComplete={handleOnboardingDone} />
      )}

      {screen === 'MENU' && user && profile && (
        <MainMenu
          profile={profile}
          activeSession={activeSession}
          totalWordPairs={totalWordPairs}
          customWallpaperUrl={wallpaperUrl}
          soundEnabled={appSettings.soundEnabled}
          onToggleSound={handleToggleSoundQuick}
          onNavigate={(next) => {
            if (next === 'SETUP') setSetupInitialMode('CLASSIC');
            setScreen(next);
          }}
          onResumeActive={() => {
            if (activeSession) {
              setPlayingSession(activeSession);
              setScreen('GAME');
            }
          }}
          onDiscardActive={() => {
            setActiveSession(null);
            setPlayingSession(null);
            void saveActiveSession(user.uid, null).catch(() => {});
          }}
          onLogout={() => void handleLogout()}
        />
      )}

      {screen === 'SETUP' && user && (
        <GameSetupScreen
          initialMode={setupInitialMode}
          appSettings={appSettings}
          savedPlayers={savedPlayers}
          customWords={customWords}
          onBack={() => setScreen('MENU')}
          onSaveProfilePlayer={(player) =>
            saveSavedPlayer(user.uid, player).catch((err) =>
              notify('error', getFirebaseErrorMessage(err)),
            )
          }
          onDeleteProfilePlayer={(playerId) =>
            deleteSavedPlayer(user.uid, playerId).catch((err) =>
              notify('error', getFirebaseErrorMessage(err)),
            )
          }
          onStartGame={handleStartPassAndPlay}
        />
      )}

      {screen === 'GAME' && playingSession && (
        <PassAndPlayFlow
          session={playingSession}
          soundEnabled={appSettings.soundEnabled}
          onToggleSound={handleToggleSoundQuick}
          onUpdateSession={handleUpdateGameSession}
          onCompleteGame={handleCompletePassAndPlay}
          onPlayAgain={() => {
            setSetupInitialMode(playingSession.gameMode);
            setPlayingSession(null);
            setScreen('SETUP');
          }}
          onExitToMenu={() => {
            setPlayingSession(null);
            setScreen('MENU');
          }}
        />
      )}

      {screen === 'ONLINE' && user && profile && (
        <OnlineRoomScreen
          profile={profile}
          customWords={customWords}
          usedWordIds={usedWordIds}
          initialRoomCode={pendingRoomCode}
          onBack={() => {
            setPendingRoomCode(null);
            setScreen('MENU');
          }}
          onSaveOnlineHistory={handleSaveOnlineHistory}
        />
      )}

      {screen === 'HOW_TO_PLAY' && <HowToPlayScreen onBack={() => setScreen('MENU')} />}

      {screen === 'GAME_MODES' && (
        <GameModesScreen
          onBack={() => setScreen('MENU')}
          onSelectMode={(mode) => {
            setSetupInitialMode(mode);
            setScreen('SETUP');
          }}
        />
      )}

      {screen === 'CATEGORIES' && user && (
        <CategoriesScreen
          customWords={customWords}
          hideWordSpoilers={Boolean(activeSession && activeSession.currentPhase !== 'GAME_OVER')}
          onBack={() => setScreen('MENU')}
          onSaveCustomWord={(pair) =>
            saveCustomWord(user.uid, pair).catch((err) =>
              notify('error', getFirebaseErrorMessage(err)),
            )
          }
          onDeleteCustomWord={(id) =>
            deleteCustomWord(user.uid, id).catch((err) =>
              notify('error', getFirebaseErrorMessage(err)),
            )
          }
        />
      )}

      {screen === 'STATISTICS' && user && profile && (
        <StatisticsScreen
          profile={profile}
          savedPlayers={savedPlayers}
          history={history}
          onBack={() => setScreen('MENU')}
          onDeleteHistory={(id) =>
            deleteGameHistory(user.uid, id).catch((err) =>
              notify('error', getFirebaseErrorMessage(err)),
            )
          }
        />
      )}

      {screen === 'STUDIO_AI' && (
        <StudioAIScreen
          customWallpaperUrl={wallpaperUrl}
          onApplyWallpaper={(url) => {
            setLocalWallpaperUrl(url);
            if (!url) {
              handleUpdateSettings({ customWallpaperUrl: null });
            } else {
              notify('info', 'Latar kustom diterapkan di menu utama.');
            }
          }}
          onBack={() => setScreen('MENU')}
        />
      )}

      {screen === 'SETTINGS' && (
        <SettingsScreen
          settings={appSettings}
          onUpdate={handleUpdateSettings}
          onResetAllData={handleResetAllData}
          onBack={() => setScreen('MENU')}
        />
      )}

      {screen === 'ABOUT' && <AboutScreen onBack={() => setScreen('MENU')} />}
    </div>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <BayangApp />
    </AppErrorBoundary>
  );
}
