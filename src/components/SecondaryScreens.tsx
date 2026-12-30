import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Copy,
  Moon,
  Plus,
  Sun,
  Trash2,
  Trophy,
} from 'lucide-react';
import { WORD_CATEGORIES, getAllWordPairs, getWordCategoryCounts } from '../data/wordDatabase';
import { getFavoriteRole, getModeDisplayName, getRoleDisplayName, makeId } from '../engine/gameEngine';
import { RECOMMENDED_RTDB_RULES } from '../firebase/database';
import type {
  AppSettings,
  GameHistoryRecord,
  GameMode,
  SavedPlayer,
  TieRule,
  UserProfile,
  WordPair,
} from '../types/game';
import { BayangLogo } from './Logo';
import { playClick, playError, playToggle } from '../utils/audio';

function SubHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <header className="sticky top-0 z-20 bg-[#F4F6FA]/95 dark:bg-[#0B0F17]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 pt-safe">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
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
          {title}
        </h1>
        <div className="w-11" />
      </div>
    </header>
  );
}

/* ---------------- HOW TO PLAY ---------------- */
export function HowToPlayScreen({ onBack }: { onBack: () => void }) {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <SubHeader title="Cara Bermain" onBack={onBack} />
      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 pb-16 space-y-6">
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
            Tiga Peran Utama
          </h2>
          <div className="space-y-4 divide-y divide-slate-100 dark:divide-slate-800">
            <div className="pt-2 first:pt-0">
              <p className="font-display font-bold text-base text-[#3B82F6] dark:text-[#60A5FA]">
                Warga (Civilian)
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Menerima kata rahasia utama yang sama dengan Warga lainnya. Berikan petunjuk yang cukup jelas untuk Warga lain tetapi jangan terlalu mudah ditebak penyamar. Menang jika semua Undercover dan Mr. White tereliminasi.
              </p>
            </div>
            <div className="pt-4">
              <p className="font-display font-bold text-base text-[#8B5CF6] dark:text-[#C4B5FD]">
                Undercover
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Menerima kata yang berbeda namun mirip dengan kata Warga (contoh: Warga mendapat &ldquo;Pantai&rdquo;, Undercover mendapat &ldquo;Laut&rdquo;). Berbaurlah dan hindari kecurigaan sampai tim penyamar menyamai jumlah Warga.
              </p>
            </div>
            <div className="pt-4">
              <p className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                Mr. White
              </p>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Tidak menerima kata rahasia sama sekali. Dengarkan petunjuk pemain lain dengan teliti untuk berpura-pura tahu. Jika tereliminasi lewat voting, Mr. White mendapat satu kesempatan terakhir untuk menebak kata Warga dan langsung menang sendiri jika benar!
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
            Alur Permainan
          </h2>
          <ol className="space-y-3 text-sm text-slate-600 dark:text-slate-300 list-decimal list-inside leading-relaxed">
            <li>Tambahkan 3–20 pemain lalu pilih mode, peran, dan kategori kata.</li>
            <li>Oper ponsel satu per satu agar setiap pemain membuka kartu identitasnya secara pribadi.</li>
            <li>Pada fase diskusi, setiap pemain mengucapkan satu petunjuk singkat tanpa menyebut kata rahasianya.</li>
            <li>Saat waktu diskusi selesai, lakukan pemungutan suara rahasia untuk memilih satu tersangka.</li>
            <li>Pemain dengan suara terbanyak tereliminasi. Jika seri, aturan seri yang dipilih akan berlaku.</li>
            <li>Jika Mr. White tereliminasi, ia mendapat satu kesempatan terakhir untuk menebak kata rahasia Warga.</li>
          </ol>
        </div>
      </main>
    </div>
  );
}

/* ---------------- GAME MODES ---------------- */
export function GameModesScreen({
  onBack,
  onSelectMode,
}: {
  onBack: () => void;
  onSelectMode: (mode: GameMode) => void;
}) {
  const modes: Array<{ mode: GameMode; title: string; desc: string; bestFor: string }> = [
    {
      mode: 'CLASSIC',
      title: 'Mode Klasik',
      desc: 'Kombinasi seimbang antara Warga, Undercover, dan Mr. White sesuai jumlah pemain.',
      bestFor: 'Ideal untuk 5–12 pemain',
    },
    {
      mode: 'UNDERCOVER_ONLY',
      title: 'Undercover Saja',
      desc: 'Tanpa Mr. White. Semua pemain mendapat kata rahasia, sehingga permainan lebih cepat dan fokus pada deduksi kata.',
      bestFor: 'Ideal untuk 3–8 pemain pemula',
    },
    {
      mode: 'MR_WHITE_ONLY',
      title: 'Mr. White Saja',
      desc: 'Tanpa Undercover. Hanya ada satu atau lebih Mr. White yang sama sekali tidak mengetahui kata rahasia.',
      bestFor: 'Ideal untuk 4–12 pemain',
    },
    {
      mode: 'CHAOS',
      title: 'Mode Chaos',
      desc: 'Jumlah Undercover dan Mr. White diacak secara otomatis di setiap permainan agar tidak mudah ditebak.',
      bestFor: 'Ideal untuk grup besar 6–20 pemain',
    },
    {
      mode: 'CUSTOM',
      title: 'Mode Kustom',
      desc: 'Atur sendiri jumlah setiap peran, ronde diskusi, timer, aturan seri, dan tingkat kesulitan kata.',
      bestFor: 'Kontrol penuh host',
    },
  ];

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <SubHeader title="Mode Permainan" onBack={onBack} />
      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 pb-16">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {modes.map((m) => (
            <div
              key={m.mode}
              className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  {m.title}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{m.bestFor}</p>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {m.desc}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  onSelectMode(m.mode);
                }}
                className="w-full min-h-[44px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white text-sm font-semibold transition-colors"
              >
                Mainkan {m.title}
              </button>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}

/* ---------------- CATEGORIES & CUSTOM WORDS ---------------- */
export function CategoriesScreen({
  customWords,
  hideWordSpoilers,
  onBack,
  onSaveCustomWord,
  onDeleteCustomWord,
}: {
  customWords: WordPair[];
  hideWordSpoilers: boolean;
  onBack: () => void;
  onSaveCustomWord: (pair: WordPair) => Promise<void>;
  onDeleteCustomWord: (wordId: string) => Promise<void>;
}) {
  const [selectedCat, setSelectedCat] = useState<string>('Makanan');
  const [civWord, setCivWord] = useState('');
  const [ucWord, setUcWord] = useState('');
  const [catInput, setCatInput] = useState('Makanan');
  const [diffInput, setDiffInput] = useState<'Mudah' | 'Sedang' | 'Sulit'>('Sedang');
  const [error, setError] = useState<string | null>(null);

  const counts = getWordCategoryCounts(customWords);
  const allPairs = getAllWordPairs(customWords);
  const visiblePairs =
    selectedCat === 'Acak'
      ? allPairs
      : allPairs.filter((w) => w.category === selectedCat);

  const handleAdd = async () => {
    setError(null);
    if (!civWord.trim() || !ucWord.trim()) {
      setError('Isi kata Warga dan kata Undercover.');
      playError();
      return;
    }
    if (civWord.trim().toLowerCase() === ucWord.trim().toLowerCase()) {
      setError('Kata Warga dan kata Undercover tidak boleh sama.');
      playError();
      return;
    }
    playClick();
    await onSaveCustomWord({
      id: makeId('cw'),
      civilianWord: civWord.trim(),
      undercoverWord: ucWord.trim(),
      category: catInput,
      difficulty: diffInput,
      similarity: 'Tinggi',
      isCustom: true,
      createdAt: Date.now(),
    });
    setCivWord('');
    setUcWord('');
    setSelectedCat(catInput);
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <SubHeader title="Kategori & Kata" onBack={onBack} />
      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 pb-16 space-y-6">
        {/* Add custom word pair (saved to RTDB under users/$uid/customWords) */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div>
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Tambah Pasangan Kata Kustom
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tersimpan pribadi di akunmu dan otomatis ikut diacak saat bermain.
            </p>
          </div>
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-center gap-2 text-xs text-rose-500">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={civWord}
              onChange={(e) => setCivWord(e.target.value)}
              placeholder="Kata Warga (contoh: Pecel)"
              maxLength={40}
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={ucWord}
              onChange={(e) => setUcWord(e.target.value)}
              placeholder="Kata Undercover (contoh: Lotek)"
              maxLength={40}
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <select
              value={catInput}
              onChange={(e) => setCatInput(e.target.value)}
              className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              {WORD_CATEGORIES.filter((c) => c !== 'Acak').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={diffInput}
              onChange={(e) => setDiffInput(e.target.value as 'Mudah' | 'Sedang' | 'Sulit')}
              className="min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="Mudah">Mudah</option>
              <option value="Sedang">Sedang</option>
              <option value="Sulit">Sulit</option>
            </select>
            <button
              type="button"
              onClick={() => void handleAdd()}
              className="col-span-2 sm:col-span-1 min-h-[44px] px-4 rounded-xl bg-[#3B82F6] text-white text-sm font-semibold flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Simpan</span>
            </button>
          </div>
        </div>

        {/* Category selector */}
        <div className="flex flex-wrap gap-2">
          {WORD_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                playClick();
                setSelectedCat(cat);
              }}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-medium border transition-colors ${
                selectedCat === cat
                  ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                  : 'bg-white dark:bg-[#111827] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {cat} <span className="opacity-70 tabular-nums">({counts[cat] || 0})</span>
            </button>
          ))}
        </div>

        {hideWordSpoilers ? (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Daftar kata disembunyikan sementara karena ada permainan aktif yang sedang berlangsung.
          </div>
        ) : (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80">
            {visiblePairs.map((pair) => (
              <div key={pair.id} className="px-5 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {pair.civilianWord} <span className="text-slate-400 font-normal">/</span> {pair.undercoverWord}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {pair.category} · {pair.difficulty} · Kemiripan {pair.similarity}
                    {pair.isCustom ? ' · Kustom' : ''}
                  </p>
                </div>
                {pair.isCustom && (
                  <button
                    type="button"
                    aria-label="Hapus kata kustom"
                    onClick={() => {
                      playClick();
                      void onDeleteCustomWord(pair.id);
                    }}
                    className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

/* ---------------- STATISTICS & HISTORY ---------------- */
export function StatisticsScreen({
  profile,
  savedPlayers,
  history,
  onBack,
  onDeleteHistory,
}: {
  profile: UserProfile;
  savedPlayers: SavedPlayer[];
  history: GameHistoryRecord[];
  onBack: () => void;
  onDeleteHistory: (id: string) => Promise<void>;
}) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const winRate =
    profile.stats.totalGames > 0
      ? Math.round((profile.stats.wins / profile.stats.totalGames) * 100)
      : 0;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <SubHeader title="Statistik & Riwayat" onBack={onBack} />
      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 pb-16 space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Total Permainan', value: profile.stats.totalGames },
            { label: 'Kemenangan', value: profile.stats.wins },
            { label: 'Rasio Menang', value: `${winRate}%` },
            { label: 'Peran Favorit', value: getFavoriteRole(profile.stats) },
          ].map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4"
            >
              <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
              <p className="mt-1 font-mono font-bold text-xl text-slate-900 dark:text-white tabular-nums truncate">
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* Saved players leaderboard */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-display font-bold text-base text-slate-900 dark:text-white mb-3">
            Profil Pemain Tersimpan
          </h2>
          {savedPlayers.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Belum ada profil pemain tersimpan. Tambahkan pemain saat menyiapkan permainan.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {[...savedPlayers]
                .sort((a, b) => b.stats.wins - a.stats.wins)
                .map((sp) => (
                  <div key={sp.id} className="py-3 flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0"
                      style={{ backgroundColor: sp.avatarColor }}
                    >
                      {sp.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {sp.name}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {sp.stats.totalGames} main · {sp.stats.wins} menang · {sp.stats.losses} kalah
                      </p>
                    </div>
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      W:{sp.stats.civilianWins} U:{sp.stats.undercoverWins} MW:{sp.stats.mrWhiteWins}
                    </span>
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Game history */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-display font-bold text-base text-slate-900 dark:text-white mb-3">
            Riwayat Pertandingan
          </h2>
          {history.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Belum ada pertandingan yang selesai. Selesaikan satu game untuk melihat riwayatnya di sini.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {history.map((h) => {
                const open = expandedId === h.id;
                const dateStr = new Date(h.endedAt).toLocaleString('id-ID', {
                  day: '2-digit',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                });
                return (
                  <div key={h.id} className="py-3.5 space-y-2">
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        setExpandedId(open ? null : h.id);
                      }}
                      className="w-full flex items-center justify-between gap-3 text-left"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                          <Trophy className="w-3.5 h-3.5 text-[#3B82F6] shrink-0" />
                          <span className="truncate">{h.winner.label}</span>
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {dateStr} · {getModeDisplayName(h.gameMode)} · {h.players.length} pemain · {h.totalRounds} ronde
                          {h.isOnline ? ` · Online (${h.roomCode})` : ''}
                        </p>
                      </div>
                      <span className="text-xs text-[#3B82F6] shrink-0">
                        {open ? 'Tutup' : 'Detail'}
                      </span>
                    </button>

                    {open && (
                      <div className="pt-2 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                        <p>
                          Kata Warga: <strong>{h.civilianWord}</strong> · Kata Undercover:{' '}
                          <strong>{h.undercoverWord}</strong>
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                          {h.players.map((p) => (
                            <div key={p.id} className="flex items-center justify-between py-1">
                              <span>{p.name}</span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {getRoleDisplayName(p.role)}
                                {p.isWinner ? ' · Menang' : ''}
                              </span>
                            </div>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            playClick();
                            void onDeleteHistory(h.id);
                          }}
                          className="mt-2 inline-flex items-center gap-1.5 text-xs text-rose-500 hover:underline min-h-[36px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Hapus riwayat ini</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

/* ---------------- SETTINGS ---------------- */
export function SettingsScreen({
  settings,
  onUpdate,
  onResetAllData,
  onBack,
}: {
  settings: AppSettings;
  onUpdate: (patch: Partial<AppSettings>) => void;
  onResetAllData: () => Promise<void>;
  onBack: () => void;
}) {
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [copiedRules, setCopiedRules] = useState(false);

  const handleCopyRules = async () => {
    playClick();
    try {
      await navigator.clipboard.writeText(RECOMMENDED_RTDB_RULES);
      setCopiedRules(true);
      window.setTimeout(() => setCopiedRules(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <SubHeader title="Pengaturan" onBack={onBack} />
      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 pb-16 space-y-5">
        {/* Theme & feedback */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
            Tampilan &amp; Umpan Balik
          </h2>

          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-slate-700 dark:text-slate-300">Tema aplikasi</span>
            <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  playClick();
                  onUpdate({ theme: 'dark' });
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  settings.theme === 'dark'
                    ? 'bg-[#1E293B] text-white'
                    : 'text-slate-500'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Gelap
              </button>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  onUpdate({ theme: 'light' });
                }}
                className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                  settings.theme === 'light'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Terang
              </button>
            </div>
          </div>

          <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[40px]">
            <span className="text-sm text-slate-700 dark:text-slate-300">Efek suara</span>
            <input
              type="checkbox"
              checked={settings.soundEnabled}
              onChange={(e) => {
                const next = e.target.checked;
                onUpdate({ soundEnabled: next });
                if (next) window.setTimeout(() => playToggle(true), 20);
              }}
              className="w-5 h-5 rounded text-[#3B82F6]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer min-h-[40px]">
            <span className="text-sm text-slate-700 dark:text-slate-300">Getaran (haptik)</span>
            <input
              type="checkbox"
              checked={settings.vibrationEnabled}
              onChange={(e) => {
                playToggle(e.target.checked);
                onUpdate({ vibrationEnabled: e.target.checked });
              }}
              className="w-5 h-5 rounded text-[#3B82F6]"
            />
          </label>

          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-slate-700 dark:text-slate-300">Intensitas animasi 3D</span>
            <select
              value={settings.animationIntensity}
              onChange={(e) =>
                onUpdate({
                  animationIntensity: e.target.value as AppSettings['animationIntensity'],
                })
              }
              className="min-h-[40px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
            >
              <option value="normal">Normal</option>
              <option value="subtle">Halus</option>
              <option value="off">Mati</option>
            </select>
          </div>
        </div>

        {/* Default gameplay timers & rules */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
            Default Permainan
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Timer diskusi (detik)
              </label>
              <select
                value={settings.defaultDiscussionTimerSec}
                onChange={(e) =>
                  onUpdate({ defaultDiscussionTimerSec: Number(e.target.value) })
                }
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums"
              >
                {[30, 45, 60, 90, 120].map((s) => (
                  <option key={s} value={s}>{s} detik</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Timer voting (detik)
              </label>
              <select
                value={settings.defaultVotingTimerSec}
                onChange={(e) =>
                  onUpdate({ defaultVotingTimerSec: Number(e.target.value) })
                }
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums"
              >
                {[30, 45, 60, 90].map((s) => (
                  <option key={s} value={s}>{s} detik</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Durasi tampil kartu rahasia
              </label>
              <select
                value={settings.defaultRevealDurationSec}
                onChange={(e) =>
                  onUpdate({ defaultRevealDurationSec: Number(e.target.value) })
                }
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums"
              >
                <option value={0}>Manual (tanpa batas)</option>
                <option value={8}>8 detik</option>
                <option value={12}>12 detik</option>
                <option value={20}>20 detik</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                Aturan saat seri
              </label>
              <select
                value={settings.defaultTieRule}
                onChange={(e) =>
                  onUpdate({ defaultTieRule: e.target.value as TieRule })
                }
                className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
              >
                <option value="REVOTE">Voting ulang</option>
                <option value="NO_ELIMINATION">Tidak eliminasi</option>
                <option value="RANDOM">Eliminasi acak</option>
              </select>
            </div>
          </div>
        </div>

        {/* Firebase RTDB Security Rules helper */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
                Aturan Keamanan Realtime Database
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Salin ke Firebase Console → Realtime Database → Rules agar setiap akun hanya bisa mengakses datanya sendiri.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowRules((s) => !s)}
              className="min-h-[40px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 shrink-0"
            >
              {showRules ? 'Tutup' : 'Lihat'}
            </button>
          </div>
          {showRules && (
            <div className="space-y-2">
              <pre className="p-3 rounded-xl bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-60">
                {RECOMMENDED_RTDB_RULES}
              </pre>
              <button
                type="button"
                onClick={() => void handleCopyRules()}
                className="min-h-[40px] px-4 rounded-xl bg-[#3B82F6] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {copiedRules ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedRules ? 'Disalin!' : 'Salin Rules'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Reset account data */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-rose-500/30 p-5 flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display font-bold text-base text-rose-600 dark:text-rose-400">
              Reset Data Akun
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Hapus riwayat permainan, statistik, kata kustom, dan daftar pemain di akunmu.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              playClick();
              setShowResetConfirm(true);
            }}
            className="min-h-[44px] px-4 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold shrink-0"
          >
            Reset Data
          </button>
        </div>
      </main>

      {showResetConfirm && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-4">
            <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              Yakin reset seluruh data akun?
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Tindakan ini tidak bisa dibatalkan. Semua riwayat pertandingan, kata kustom, dan statistik akan dihapus permanen.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-sm font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setShowResetConfirm(false);
                  void onResetAllData();
                }}
                className="min-h-[44px] rounded-xl bg-rose-500 text-white text-sm font-semibold"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- ABOUT ---------------- */
export function AboutScreen({ onBack }: { onBack: () => void }) {
  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <SubHeader title="Tentang Game" onBack={onBack} />
      <main className="max-w-2xl w-full mx-auto px-4 sm:px-6 py-10 space-y-6 text-center">
        <div className="flex justify-center">
          <BayangLogo size={56} wordmarkClassName="text-3xl" />
        </div>
        <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
          BAYANG adalah permainan deduksi sosial multipemain berbahasa Indonesia untuk 3–20 pemain. Terinspirasi dari permainan tebak kata peran tersembunyi, dirancang dengan privasi ketat saat oper ponsel maupun bermain online lintas perangkat.
        </p>
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 text-left space-y-2 text-sm text-slate-600 dark:text-slate-300">
          <p>• Semua profil, riwayat laga, pengaturan, dan kata kustom disimpan per ID akun di Firebase Realtime Database.</p>
          <p>• Tidak ada data dummy atau akun palsu — setiap pemain masuk ke akunnya sendiri.</p>
          <p>• Mode Online menggunakan kode ruang 6 karakter dan QR code dengan isolasi peran per pengguna.</p>
        </div>
      </main>
    </div>
  );
}
