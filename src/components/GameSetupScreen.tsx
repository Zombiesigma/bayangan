import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Edit2,
  Minus,
  Play,
  Plus,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AVATAR_COLORS,
  EMPTY_STATS,
  type AppSettings,
  type Difficulty,
  type GameMode,
  type GameSettings,
  type SavedPlayer,
  type TieRule,
  type WordPair,
} from '../types/game';
import { WORD_CATEGORIES } from '../data/wordDatabase';
import {
  getModeDisplayName,
  getRecommendedRoles,
  makeId,
  validateGameConfiguration,
} from '../engine/gameEngine';
import { playClick, playError } from '../utils/audio';

interface SetupPlayerDraft {
  id: string;
  savedPlayerId?: string;
  name: string;
  avatarColor: string;
}

interface GameSetupScreenProps {
  initialMode?: GameMode;
  appSettings: AppSettings;
  savedPlayers: SavedPlayer[];
  customWords: WordPair[];
  onBack: () => void;
  onSaveProfilePlayer: (player: SavedPlayer) => Promise<void>;
  onDeleteProfilePlayer: (playerId: string) => Promise<void>;
  onStartGame: (params: {
    players: SetupPlayerDraft[];
    settings: GameSettings;
  }) => void;
}

const MODES: GameMode[] = ['CLASSIC', 'UNDERCOVER_ONLY', 'MR_WHITE_ONLY', 'CHAOS', 'CUSTOM'];
const DIFFICULTIES: Difficulty[] = ['Acak', 'Mudah', 'Sedang', 'Sulit'];

export function GameSetupScreen({
  initialMode = 'CLASSIC',
  appSettings,
  savedPlayers,
  customWords,
  onBack,
  onSaveProfilePlayer,
  onDeleteProfilePlayer,
  onStartGame,
}: GameSetupScreenProps) {
  const [players, setPlayers] = useState<SetupPlayerDraft[]>(() => {
    if (savedPlayers.length >= 3) {
      return savedPlayers.slice(0, 6).map((sp) => ({
        id: makeId('draft'),
        savedPlayerId: sp.id,
        name: sp.name,
        avatarColor: sp.avatarColor,
      }));
    }
    return savedPlayers.map((sp) => ({
      id: makeId('draft'),
      savedPlayerId: sp.id,
      name: sp.name,
      avatarColor: sp.avatarColor,
    }));
  });

  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>(
    AVATAR_COLORS[players.length % AVATAR_COLORS.length],
  );
  const [saveToRoster, setSaveToRoster] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const [settings, setSettings] = useState<GameSettings>(() => {
    const rec = getRecommendedRoles(Math.max(6, players.length), initialMode);
    return {
      gameMode: initialMode,
      undercoverCount: rec.undercoverCount,
      mrWhiteEnabled: rec.mrWhiteEnabled,
      mrWhiteCount: rec.mrWhiteCount,
      discussionRounds: 1,
      tieRule: appSettings.defaultTieRule,
      category: 'Acak',
      difficulty: 'Acak',
      discussionTimerSec: appSettings.defaultDiscussionTimerSec,
      votingTimerSec: appSettings.defaultVotingTimerSec,
      revealDurationSec: appSettings.defaultRevealDurationSec,
      allowSelfVote: appSettings.defaultAllowSelfVote,
      revealRoleOnElimination: appSettings.defaultRevealRoleOnElimination,
      allowSkipClue: appSettings.defaultAllowSkipClue,
      specialRolesChaos: initialMode === 'CHAOS',
    };
  });

  const validation = useMemo(
    () =>
      validateGameConfiguration(
        players.map((p) => p.name),
        settings,
      ),
    [players, settings],
  );

  const applyMode = (mode: GameMode) => {
    playClick();
    const rec = getRecommendedRoles(Math.max(3, players.length), mode);
    setSettings((prev) => ({
      ...prev,
      gameMode: mode,
      undercoverCount: rec.undercoverCount,
      mrWhiteEnabled: rec.mrWhiteEnabled,
      mrWhiteCount: rec.mrWhiteCount,
      specialRolesChaos: mode === 'CHAOS',
    }));
  };

  const applyRecommended = (nextCount: number, mode = settings.gameMode) => {
    if (mode === 'CUSTOM') return;
    const rec = getRecommendedRoles(nextCount, mode);
    setSettings((prev) => ({
      ...prev,
      undercoverCount: rec.undercoverCount,
      mrWhiteEnabled: rec.mrWhiteEnabled,
      mrWhiteCount: rec.mrWhiteCount,
    }));
  };

  const handleAddPlayer = async () => {
    setLocalError(null);
    const trimmed = newName.trim();
    if (!trimmed) {
      setLocalError('Masukkan nama pemain terlebih dahulu.');
      playError();
      return;
    }
    if (players.length >= 20) {
      setLocalError('Maksimal 20 pemain dalam satu permainan.');
      playError();
      return;
    }
    if (players.some((p) => p.name.toLowerCase() === trimmed.toLowerCase())) {
      setLocalError(`Nama "${trimmed}" sudah ada dalam daftar pemain.`);
      playError();
      return;
    }

    playClick();
    let savedPlayerId: string | undefined;
    if (saveToRoster) {
      const existing = savedPlayers.find(
        (sp) => sp.name.toLowerCase() === trimmed.toLowerCase(),
      );
      if (existing) {
        savedPlayerId = existing.id;
      } else {
        const sp: SavedPlayer = {
          id: makeId('sp'),
          name: trimmed,
          avatarColor: newColor,
          createdAt: Date.now(),
          stats: { ...EMPTY_STATS },
        };
        savedPlayerId = sp.id;
        void onSaveProfilePlayer(sp).catch(() => {});
      }
    }

    const next = [
      ...players,
      { id: makeId('draft'), savedPlayerId, name: trimmed, avatarColor: newColor },
    ];
    setPlayers(next);
    setNewName('');
    setNewColor(AVATAR_COLORS[next.length % AVATAR_COLORS.length]);
    applyRecommended(next.length);
  };

  const handleToggleSavedPlayer = (sp: SavedPlayer) => {
    playClick();
    setLocalError(null);
    const exists = players.some(
      (p) => p.savedPlayerId === sp.id || p.name.toLowerCase() === sp.name.toLowerCase(),
    );
    if (exists) {
      const next = players.filter(
        (p) => p.savedPlayerId !== sp.id && p.name.toLowerCase() !== sp.name.toLowerCase(),
      );
      setPlayers(next);
      applyRecommended(next.length);
    } else {
      if (players.length >= 20) {
        setLocalError('Maksimal 20 pemain.');
        playError();
        return;
      }
      const next = [
        ...players,
        {
          id: makeId('draft'),
          savedPlayerId: sp.id,
          name: sp.name,
          avatarColor: sp.avatarColor,
        },
      ];
      setPlayers(next);
      applyRecommended(next.length);
    }
  };

  const handleRemovePlayer = (id: string) => {
    playClick();
    const next = players.filter((p) => p.id !== id);
    setPlayers(next);
    applyRecommended(next.length);
  };

  const handleSaveEdit = async (id: string) => {
    const trimmed = editingName.trim();
    if (!trimmed) {
      setLocalError('Nama pemain tidak boleh kosong.');
      playError();
      return;
    }
    if (
      players.some(
        (p) => p.id !== id && p.name.toLowerCase() === trimmed.toLowerCase(),
      )
    ) {
      setLocalError(`Nama "${trimmed}" sudah digunakan.`);
      playError();
      return;
    }
    playClick();
    setPlayers((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: trimmed } : p)),
    );
    const target = players.find((p) => p.id === id);
    if (target?.savedPlayerId) {
      const sp = savedPlayers.find((s) => s.id === target.savedPlayerId);
      if (sp) {
        void onSaveProfilePlayer({ ...sp, name: trimmed }).catch(() => {});
      }
    }
    setEditingId(null);
    setLocalError(null);
  };

  const handleStart = () => {
    if (!validation.valid) {
      setLocalError(validation.errors[0]);
      playError();
      return;
    }
    playClick();
    onStartGame({ players, settings });
  };

  const customCount = customWords.length;

  return (
    <div className="min-h-[100dvh] w-full flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <header className="sticky top-0 z-20 bg-[#F4F6FA]/95 dark:bg-[#0B0F17]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 pt-safe">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => {
              playClick();
              onBack();
            }}
            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800"
            aria-label="Kembali"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="font-display font-semibold text-base text-slate-900 dark:text-white truncate">
            Persiapan Permainan
          </h1>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {players.length}/20
          </span>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-40 flex-1">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left column: Player Registration */}
          <section className="lg:col-span-6 space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    Daftar Pemain
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tambahkan 3–20 pemain yang berada di ruangan.
                  </p>
                </div>
                <span className="text-xs font-mono text-[#3B82F6] dark:text-[#60A5FA] tabular-nums">
                  {players.length} orang
                </span>
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddPlayer();
                    }
                  }}
                  placeholder="Ketik nama pemain..."
                  maxLength={24}
                  className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                />
                <button
                  type="button"
                  onClick={() => void handleAddPlayer()}
                  className="min-h-[46px] px-4 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Tambah</span>
                </button>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {AVATAR_COLORS.slice(0, 8).map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={`Warna ${c}`}
                      onClick={() => setNewColor(c)}
                      className={`w-6 h-6 rounded-full transition-transform ${
                        newColor === c
                          ? 'scale-110 ring-2 ring-offset-2 ring-offset-white dark:ring-offset-[#111827] ring-[#3B82F6]'
                          : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveToRoster}
                    onChange={(e) => setSaveToRoster(e.target.checked)}
                    className="rounded border-slate-400 text-[#3B82F6] focus:ring-[#3B82F6]"
                  />
                  Simpan ke profil akun
                </label>
              </div>

              {/* Active roster list */}
              <div className="mt-5 divide-y divide-slate-100 dark:divide-slate-800/80">
                {players.length === 0 ? (
                  <div className="py-8 text-center">
                    <Users className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Belum ada pemain. Tambahkan minimal 3 pemain untuk memulai.
                    </p>
                  </div>
                ) : (
                  players.map((p, idx) => (
                    <div key={p.id} className="py-2.5 flex items-center gap-3 min-h-[54px]">
                      <span className="w-5 text-xs font-mono text-slate-400 tabular-nums shrink-0">
                        {idx + 1}.
                      </span>
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0"
                        style={{ backgroundColor: p.avatarColor }}
                      >
                        {p.name.slice(0, 1).toUpperCase()}
                      </div>
                      {editingId === p.id ? (
                        <div className="flex-1 flex items-center gap-2 min-w-0">
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveEdit(p.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            maxLength={24}
                            autoFocus
                            className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-[#3B82F6] text-sm text-slate-900 dark:text-white focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(p.id)}
                            className="min-h-[38px] min-w-[38px] rounded-lg bg-[#3B82F6] text-white flex items-center justify-center"
                            aria-label="Simpan nama"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                            aria-label="Batal"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="flex-1 text-sm font-medium text-slate-900 dark:text-white truncate">
                            {p.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              playClick();
                              setEditingId(p.id);
                              setEditingName(p.name);
                            }}
                            aria-label={`Edit ${p.name}`}
                            className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePlayer(p.id)}
                            aria-label={`Hapus ${p.name}`}
                            className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Saved players from Firebase RTDB */}
            {savedPlayers.length > 0 && (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-1">
                  Profil Tersimpan di Akunmu
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
                  Ketuk nama untuk memasukkan atau mengeluarkan dari permainan ini.
                </p>
                <div className="flex flex-wrap gap-2">
                  {savedPlayers.map((sp) => {
                    const active = players.some(
                      (p) =>
                        p.savedPlayerId === sp.id ||
                        p.name.toLowerCase() === sp.name.toLowerCase(),
                    );
                    return (
                      <div key={sp.id} className="inline-flex items-center">
                        <button
                          type="button"
                          onClick={() => handleToggleSavedPlayer(sp)}
                          className={`min-h-[40px] pl-2.5 pr-3 rounded-xl text-xs font-medium flex items-center gap-2 border transition-colors ${
                            active
                              ? 'bg-[#3B82F6]/15 border-[#3B82F6] text-[#1D4ED8] dark:text-[#93C5FD]'
                              : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                          }`}
                        >
                          <span
                            className="w-5 h-5 rounded-md flex items-center justify-center text-[10px] text-white font-bold"
                            style={{ backgroundColor: sp.avatarColor }}
                          >
                            {sp.name.slice(0, 1).toUpperCase()}
                          </span>
                          <span>{sp.name}</span>
                          {active && <Check className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          aria-label={`Hapus profil ${sp.name} permanen`}
                          onClick={() => {
                            playClick();
                            void onDeleteProfilePlayer(sp.id);
                          }}
                          className="ml-1 min-h-[36px] min-w-[28px] flex items-center justify-center text-slate-400 hover:text-rose-500"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* Right column: Game Configuration */}
          <section className="lg:col-span-6 space-y-5">
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-5">
              <div>
                <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white mb-3">
                  Mode Permainan
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {MODES.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => applyMode(m)}
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl text-xs font-semibold border transition-colors text-center leading-tight min-w-0 ${
                        settings.gameMode === m
                          ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                      }`}
                    >
                      {getModeDisplayName(m)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Role Distribution Summary & Steppers */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Distribusi Peran
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {validation.effectiveCivilian} Warga · {validation.effectiveUndercover} Undercover · {validation.effectiveMrWhite} Mr. White
                  </span>
                </div>

                {settings.gameMode !== 'MR_WHITE_ONLY' && (
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        Jumlah Undercover
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Mendapat kata berbeda yang mirip
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          setSettings((s) => ({
                            ...s,
                            undercoverCount: Math.max(0, s.undercoverCount - 1),
                          }));
                        }}
                        className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-white"
                        aria-label="Kurangi Undercover"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-8 text-center font-mono font-bold text-base tabular-nums text-slate-900 dark:text-white">
                        {settings.undercoverCount}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          setSettings((s) => ({
                            ...s,
                            undercoverCount: Math.min(8, s.undercoverCount + 1),
                          }));
                        }}
                        className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-white"
                        aria-label="Tambah Undercover"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {settings.gameMode !== 'UNDERCOVER_ONLY' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          Aktifkan Mr. White
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Tanpa kata rahasia, bisa menebak saat tereliminasi
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={settings.mrWhiteEnabled}
                        disabled={settings.gameMode === 'MR_WHITE_ONLY'}
                        onClick={() => {
                          playClick();
                          setSettings((s) => ({
                            ...s,
                            mrWhiteEnabled: !s.mrWhiteEnabled,
                            mrWhiteCount: !s.mrWhiteEnabled ? Math.max(1, s.mrWhiteCount) : 0,
                          }));
                        }}
                        className={`relative w-12 h-7 rounded-full transition-colors ${
                          settings.mrWhiteEnabled ? 'bg-[#8B5CF6]' : 'bg-slate-300 dark:bg-slate-700'
                        } disabled:opacity-60`}
                      >
                        <span
                          className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
                            settings.mrWhiteEnabled ? 'translate-x-5' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {settings.mrWhiteEnabled && (
                      <div className="flex items-center justify-between gap-4">
                        <p className="text-sm text-slate-700 dark:text-slate-300">
                          Jumlah Mr. White
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              playClick();
                              setSettings((s) => ({
                                ...s,
                                mrWhiteCount: Math.max(1, s.mrWhiteCount - 1),
                              }));
                            }}
                            className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-white"
                            aria-label="Kurangi Mr. White"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="w-8 text-center font-mono font-bold text-base tabular-nums text-slate-900 dark:text-white">
                            {settings.mrWhiteCount}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              playClick();
                              setSettings((s) => ({
                                ...s,
                                mrWhiteCount: Math.min(6, s.mrWhiteCount + 1),
                              }));
                            }}
                            className="w-11 h-11 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-white"
                            aria-label="Tambah Mr. White"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Word category & difficulty */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="setup-category"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Kategori kata {customCount > 0 ? `(termasuk ${customCount} kustom)` : ''}
                  </label>
                  <select
                    id="setup-category"
                    value={settings.category}
                    onChange={(e) => setSettings((s) => ({ ...s, category: e.target.value }))}
                    className="w-full min-h-[46px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                  >
                    {WORD_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="setup-difficulty"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Tingkat kesulitan
                  </label>
                  <select
                    id="setup-difficulty"
                    value={settings.difficulty}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        difficulty: e.target.value as Difficulty,
                      }))
                    }
                    className="w-full min-h-[46px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                  >
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Timers & rules */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="setup-rounds"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Ronde diskusi
                  </label>
                  <select
                    id="setup-rounds"
                    value={settings.discussionRounds}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        discussionRounds: Number(e.target.value),
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums"
                  >
                    {[1, 2, 3, 4, 5].map((r) => (
                      <option key={r} value={r}>
                        {r} ronde
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="setup-disc-timer"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Timer diskusi
                  </label>
                  <select
                    id="setup-disc-timer"
                    value={settings.discussionTimerSec}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        discussionTimerSec: Number(e.target.value),
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums"
                  >
                    {[30, 45, 60, 90, 120].map((sec) => (
                      <option key={sec} value={sec}>
                        {sec} dtk
                      </option>
                    ))}
                  </select>
                </div>

                <div className="col-span-2 sm:col-span-1">
                  <label
                    htmlFor="setup-tie"
                    className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                  >
                    Jika seri
                  </label>
                  <select
                    id="setup-tie"
                    value={settings.tieRule}
                    onChange={(e) =>
                      setSettings((s) => ({
                        ...s,
                        tieRule: e.target.value as TieRule,
                      }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="REVOTE">Voting ulang</option>
                    <option value="NO_ELIMINATION">Tidak eliminasi</option>
                    <option value="RANDOM">Eliminasi acak</option>
                  </select>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                {[
                  {
                    key: 'revealRoleOnElimination' as const,
                    label: 'Tampilkan peran saat pemain tereliminasi',
                  },
                  {
                    key: 'allowSkipClue' as const,
                    label: 'Izinkan melewati giliran petunjuk',
                  },
                  {
                    key: 'allowSelfVote' as const,
                    label: 'Izinkan memilih diri sendiri saat voting',
                  },
                ].map((opt) => (
                  <label
                    key={opt.key}
                    className="flex items-center justify-between gap-3 cursor-pointer select-none min-h-[36px]"
                  >
                    <span className="text-sm text-slate-700 dark:text-slate-300">
                      {opt.label}
                    </span>
                    <input
                      type="checkbox"
                      checked={settings[opt.key]}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, [opt.key]: e.target.checked }))
                      }
                      className="w-5 h-5 rounded border-slate-400 text-[#3B82F6] focus:ring-[#3B82F6]"
                    />
                  </label>
                ))}
              </div>
            </div>

            {(localError || !validation.valid) && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{localError || validation.errors[0]}</span>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Sticky bottom start CTA */}
      <div className="fixed bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-[#F4F6FA] via-[#F4F6FA]/95 to-transparent dark:from-[#0B0F17] dark:via-[#0B0F17]/95 dark:to-transparent pt-6 pb-safe px-4 sm:px-6">
        <div className="max-w-6xl mx-auto flex justify-end">
          <button
            type="button"
            onClick={handleStart}
            disabled={!validation.valid}
            className="w-full lg:w-auto lg:min-w-[280px] min-h-[52px] px-8 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 disabled:cursor-not-allowed text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-950/30 whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Mulai Permainan</span>
          </button>
        </div>
      </div>
    </div>
  );
}
