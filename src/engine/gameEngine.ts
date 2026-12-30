import {
  EMPTY_STATS,
  type GameMode,
  type GamePlayer,
  type GameSession,
  type GameSettings,
  type GameWinnerInfo,
  type PlayerStats,
  type Role,
  type TieRule,
  type Vote,
  type VoteResultSummary,
  type WordPair,
} from '../types/game';
import { getAllWordPairs } from '../data/wordDatabase';

/** Cryptographically fair Fisher-Yates shuffle */
export function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    let j: number;
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      j = buf[0] % (i + 1);
    } else {
      j = Math.floor(Math.random() * (i + 1));
    }
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function makeId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.getRandomValues
      ? Array.from(crypto.getRandomValues(new Uint8Array(6)))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('')
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function getRoleDisplayName(role: Role): string {
  switch (role) {
    case 'CIVILIAN':
      return 'WARGA';
    case 'UNDERCOVER':
      return 'UNDERCOVER';
    case 'MR_WHITE':
      return 'MR. WHITE';
  }
}

export function getModeDisplayName(mode: GameMode): string {
  switch (mode) {
    case 'CLASSIC':
      return 'Klasik';
    case 'UNDERCOVER_ONLY':
      return 'Undercover Saja';
    case 'MR_WHITE_ONLY':
      return 'Mr. White Saja';
    case 'CHAOS':
      return 'Chaos';
    case 'CUSTOM':
      return 'Kustom';
  }
}

/** Recommended balanced role counts for 3–20 players */
export function getRecommendedRoles(
  playerCount: number,
  mode: GameMode,
): { undercoverCount: number; mrWhiteEnabled: boolean; mrWhiteCount: number } {
  const n = Math.max(3, Math.min(20, playerCount));
  if (mode === 'UNDERCOVER_ONLY') {
    const uc = n <= 4 ? 1 : n <= 7 ? 2 : n <= 11 ? 3 : n <= 15 ? 4 : 5;
    return { undercoverCount: uc, mrWhiteEnabled: false, mrWhiteCount: 0 };
  }
  if (mode === 'MR_WHITE_ONLY') {
    const mw = n <= 6 ? 1 : n <= 11 ? 2 : n <= 16 ? 3 : 4;
    return { undercoverCount: 0, mrWhiteEnabled: true, mrWhiteCount: mw };
  }
  if (n <= 4) return { undercoverCount: 1, mrWhiteEnabled: false, mrWhiteCount: 0 };
  if (n <= 6) return { undercoverCount: 1, mrWhiteEnabled: true, mrWhiteCount: 1 };
  if (n <= 8) return { undercoverCount: 2, mrWhiteEnabled: true, mrWhiteCount: 1 };
  if (n <= 11) return { undercoverCount: 2, mrWhiteEnabled: true, mrWhiteCount: 2 };
  if (n <= 14) return { undercoverCount: 3, mrWhiteEnabled: true, mrWhiteCount: 2 };
  if (n <= 17) return { undercoverCount: 4, mrWhiteEnabled: true, mrWhiteCount: 2 };
  return { undercoverCount: 4, mrWhiteEnabled: true, mrWhiteCount: 3 };
}

export interface SetupValidationResult {
  valid: boolean;
  errors: string[];
  effectiveUndercover: number;
  effectiveMrWhite: number;
  effectiveCivilian: number;
}

export function validateGameConfiguration(
  playerNames: string[],
  settings: GameSettings,
): SetupValidationResult {
  const errors: string[] = [];
  const count = playerNames.length;

  if (count < 3) {
    errors.push('Minimal diperlukan 3 pemain untuk memulai permainan.');
  }
  if (count > 20) {
    errors.push('Maksimal 20 pemain dalam satu permainan.');
  }

  const trimmedNames = playerNames.map((n) => n.trim());
  if (trimmedNames.some((n) => n.length === 0)) {
    errors.push('Semua pemain harus memiliki nama.');
  }
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const name of trimmedNames) {
    const key = name.toLowerCase();
    if (!key) continue;
    if (seen.has(key)) duplicates.add(name);
    seen.add(key);
  }
  if (duplicates.size > 0) {
    errors.push(`Nama pemain tidak boleh duplikat: ${Array.from(duplicates).join(', ')}.`);
  }

  let effectiveUndercover = Math.max(0, settings.undercoverCount);
  let effectiveMrWhite = settings.mrWhiteEnabled ? Math.max(0, settings.mrWhiteCount) : 0;

  if (settings.gameMode === 'UNDERCOVER_ONLY') {
    effectiveMrWhite = 0;
    if (effectiveUndercover < 1) effectiveUndercover = 1;
  } else if (settings.gameMode === 'MR_WHITE_ONLY') {
    effectiveUndercover = 0;
    if (effectiveMrWhite < 1) effectiveMrWhite = 1;
  }

  const totalImpostors = effectiveUndercover + effectiveMrWhite;
  const effectiveCivilian = count - totalImpostors;

  if (settings.gameMode !== 'CHAOS') {
    if (totalImpostors < 1) {
      errors.push('Minimal harus ada 1 penyamar (Undercover atau Mr. White).');
    }
    if (effectiveCivilian < 2) {
      errors.push(
        `Jumlah Warga minimal 2 orang. Saat ini hanya ${Math.max(0, effectiveCivilian)} Warga dari ${count} pemain.`,
      );
    }
    if (effectiveUndercover >= effectiveCivilian && count >= 3) {
      errors.push('Jumlah Undercover tidak boleh sama atau lebih banyak dari jumlah Warga.');
    }
  } else if (count >= 3 && effectiveCivilian < 1) {
    errors.push('Mode Chaos tetap membutuhkan minimal 1 Warga.');
  }

  if (settings.discussionRounds < 1 || settings.discussionRounds > 5) {
    errors.push('Jumlah ronde diskusi harus antara 1 hingga 5.');
  }

  return {
    valid: errors.length === 0,
    errors,
    effectiveUndercover,
    effectiveMrWhite,
    effectiveCivilian: Math.max(0, effectiveCivilian),
  };
}

/** Pick balanced word pair avoiding recently used IDs */
export function selectWordPair(params: {
  category: string;
  difficulty: GameSettings['difficulty'];
  usedWordIds: string[];
  customWords: WordPair[];
}): WordPair {
  const all = getAllWordPairs(params.customWords);
  let pool = all;

  if (params.category && params.category !== 'Acak') {
    const byCat = pool.filter((w) => w.category === params.category);
    if (byCat.length > 0) pool = byCat;
  }

  if (params.difficulty && params.difficulty !== 'Acak') {
    const byDiff = pool.filter((w) => w.difficulty === params.difficulty);
    if (byDiff.length > 0) pool = byDiff;
  }

  const usedSet = new Set(params.usedWordIds);
  const unused = pool.filter((w) => !usedSet.has(w.id));
  const finalPool = unused.length > 0 ? unused : pool.length > 0 ? pool : all;

  if (finalPool.length === 0) {
    throw new Error('Tidak ada pasangan kata yang tersedia.');
  }

  const chosen = finalPool[Math.floor(Math.random() * finalPool.length)];
  // Randomly swap civilian/undercover word 50% of the time for maximum replayability
  const shouldSwap = Math.random() < 0.5;
  return shouldSwap
    ? {
        ...chosen,
        civilianWord: chosen.undercoverWord,
        undercoverWord: chosen.civilianWord,
      }
    : { ...chosen };
}

/** Generate randomized role list matching mode & settings */
export function buildRoleList(playerCount: number, settings: GameSettings): Role[] {
  let undercoverCount = Math.max(0, settings.undercoverCount);
  let mrWhiteCount = settings.mrWhiteEnabled ? Math.max(0, settings.mrWhiteCount) : 0;

  if (settings.gameMode === 'UNDERCOVER_ONLY') {
    mrWhiteCount = 0;
    undercoverCount = Math.max(1, Math.min(undercoverCount, Math.max(1, Math.floor((playerCount - 1) / 2))));
  } else if (settings.gameMode === 'MR_WHITE_ONLY') {
    undercoverCount = 0;
    mrWhiteCount = Math.max(1, Math.min(mrWhiteCount, Math.max(1, playerCount - 2)));
  } else if (settings.gameMode === 'CHAOS') {
    const maxImpostors = Math.max(1, Math.floor((playerCount - 1) / 2));
    const totalChaos = Math.max(1, Math.min(maxImpostors, 1 + Math.floor(Math.random() * maxImpostors)));
    mrWhiteCount = Math.random() < 0.65 ? Math.min(totalChaos, Math.random() < 0.75 ? 1 : 2) : 0;
    undercoverCount = Math.max(0, totalChaos - mrWhiteCount);
    if (undercoverCount === 0 && mrWhiteCount === 0) undercoverCount = 1;
  }

  const roles: Role[] = [];
  for (let i = 0; i < undercoverCount; i++) roles.push('UNDERCOVER');
  for (let i = 0; i < mrWhiteCount; i++) roles.push('MR_WHITE');
  while (roles.length < playerCount) roles.push('CIVILIAN');

  if (roles.length > playerCount) {
    throw new Error('Konfigurasi peran melebihi jumlah pemain.');
  }

  return shuffle(roles);
}

export interface PlayerInput {
  id?: string;
  savedPlayerId?: string;
  name: string;
  avatarColor: string;
  isHost?: boolean;
}

/** Create a complete, validated, randomized GameSession ready for Phase 1 */
export function createGameSession(params: {
  players: PlayerInput[];
  settings: GameSettings;
  usedWordIds: string[];
  customWords: WordPair[];
}): GameSession {
  const names = params.players.map((p) => p.name);
  const validation = validateGameConfiguration(names, params.settings);
  if (!validation.valid) {
    throw new Error(validation.errors[0]);
  }

  const wordPair = selectWordPair({
    category: params.settings.category,
    difficulty: params.settings.difficulty,
    usedWordIds: params.usedWordIds,
    customWords: params.customWords,
  });

  const shuffledPlayers = shuffle(params.players);
  const roles = buildRoleList(shuffledPlayers.length, params.settings);

  // Ensure Mr. White rarely speaks first in Round 1 when >= 4 players (classic party rule)
  const gamePlayers: GamePlayer[] = shuffledPlayers.map((p, idx) => {
    const role = roles[idx];
    const secretWord =
      role === 'CIVILIAN'
        ? wordPair.civilianWord
        : role === 'UNDERCOVER'
          ? wordPair.undercoverWord
          : null;
    return {
      id: p.id || makeId('pl'),
      savedPlayerId: p.savedPlayerId,
      name: p.name.trim(),
      avatarColor: p.avatarColor,
      role,
      secretWord,
      isAlive: true,
      hasVoted: false,
      hasRevealed: false,
      turnOrderIndex: idx,
      isHost: p.isHost,
    };
  });

  const turnOrder = shuffle(gamePlayers.map((p) => p.id));
  if (gamePlayers.length >= 4) {
    const firstPlayer = gamePlayers.find((p) => p.id === turnOrder[0]);
    if (firstPlayer?.role === 'MR_WHITE') {
      const swapIdx = turnOrder.findIndex((pid) => {
        const cand = gamePlayers.find((p) => p.id === pid);
        return cand && cand.role !== 'MR_WHITE';
      });
      if (swapIdx > 0) {
        const tmp = turnOrder[0];
        turnOrder[0] = turnOrder[swapIdx];
        turnOrder[swapIdx] = tmp;
      }
    }
  }

  // Keep player reveal order deterministic & natural (separate from speaker turn order)
  return {
    id: makeId('game'),
    players: gamePlayers,
    currentPhase: 'ROLE_DISTRIBUTION',
    currentRound: 1,
    totalDiscussionRounds: params.settings.discussionRounds,
    civilianWord: wordPair.civilianWord,
    undercoverWord: wordPair.undercoverWord,
    wordPairId: wordPair.id,
    category: wordPair.category,
    difficulty: wordPair.difficulty,
    turnOrder,
    activeRevealIndex: 0,
    revealCardOpen: false,
    revealHandover: false,
    activeSpeakerIndex: 0,
    activeVoterIndex: 0,
    revoteCandidateIds: null,
    currentRoundVotes: [],
    votingHistory: [],
    lastVoteResult: null,
    pendingEliminatedId: null,
    gameMode: params.settings.gameMode,
    settings: params.settings,
    winner: null,
    createdAt: Date.now(),
  };
}

/** Tally votes and apply configured tie rule */
export function calculateVoteResult(params: {
  votes: Vote[];
  round: number;
  tieRule: TieRule;
  isRevote?: boolean;
}): VoteResultSummary {
  const counts: Record<string, number> = {};
  for (const vote of params.votes) {
    counts[vote.targetId] = (counts[vote.targetId] || 0) + 1;
  }

  const entries = Object.entries(counts);
  if (entries.length === 0) {
    return {
      round: params.round,
      counts: {},
      totalVotes: 0,
      tiedPlayerIds: [],
      eliminatedPlayerId: null,
      wasTie: false,
      resolution: 'NO_ELIMINATION',
      votes: params.votes,
    };
  }

  const maxVotes = Math.max(...entries.map(([, c]) => c));
  const topIds = entries.filter(([, c]) => c === maxVotes).map(([id]) => id);

  if (topIds.length === 1) {
    return {
      round: params.round,
      counts,
      totalVotes: params.votes.length,
      tiedPlayerIds: [],
      eliminatedPlayerId: topIds[0],
      wasTie: false,
      resolution: 'NORMAL',
      votes: params.votes,
    };
  }

  // Tie detected!
  if (params.tieRule === 'REVOTE' && !params.isRevote) {
    return {
      round: params.round,
      counts,
      totalVotes: params.votes.length,
      tiedPlayerIds: topIds,
      eliminatedPlayerId: null,
      wasTie: true,
      resolution: 'REVOTE',
      votes: params.votes,
    };
  }

  if (params.tieRule === 'RANDOM') {
    const picked = topIds[Math.floor(Math.random() * topIds.length)];
    return {
      round: params.round,
      counts,
      totalVotes: params.votes.length,
      tiedPlayerIds: topIds,
      eliminatedPlayerId: picked,
      wasTie: true,
      resolution: 'RANDOM',
      votes: params.votes,
    };
  }

  // Default fallback (or second tie after revote): no elimination
  return {
    round: params.round,
    counts,
    totalVotes: params.votes.length,
    tiedPlayerIds: topIds,
    eliminatedPlayerId: null,
    wasTie: true,
    resolution: 'NO_ELIMINATION',
    votes: params.votes,
  };
}

/** Normalize Indonesian word comparison for Mr. White's final guess */
export function normalizeWordGuess(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ');
}

export function isMrWhiteGuessCorrect(guess: string, civilianWord: string): boolean {
  const g = normalizeWordGuess(guess);
  const target = normalizeWordGuess(civilianWord);
  if (!g || !target) return false;
  return g === target;
}

/** Evaluate win conditions based on alive players and mode */
export function evaluateWinCondition(
  players: Array<{ id: string; name: string; role: Role; isAlive: boolean }>,
  gameMode: GameMode,
  mrWhiteWin?: { playerId: string; playerName: string; guessedWord: string },
): GameWinnerInfo | null {
  if (mrWhiteWin) {
    return {
      type: 'MR_WHITE',
      label: 'Mr. White Menang',
      description: `${mrWhiteWin.playerName} berhasil menebak kata rahasia Warga ("${mrWhiteWin.guessedWord}").`,
      winnerIds: [mrWhiteWin.playerId],
      mrWhiteGuess: {
        ...mrWhiteWin,
        correct: true,
      },
    };
  }

  const alive = players.filter((p) => p.isAlive);
  if (alive.length === 0) {
    return {
      type: 'DRAW',
      label: 'Permainan Seri',
      description: 'Seluruh pemain telah tereliminasi.',
      winnerIds: [],
    };
  }

  const aliveCivilians = alive.filter((p) => p.role === 'CIVILIAN');
  const aliveUndercover = alive.filter((p) => p.role === 'UNDERCOVER');
  const aliveMrWhite = alive.filter((p) => p.role === 'MR_WHITE');
  const aliveImpostors = [...aliveUndercover, ...aliveMrWhite];

  // Civilians win when every impostor is eliminated
  if (aliveImpostors.length === 0) {
    return {
      type: 'CIVILIAN',
      label: 'Warga Menang',
      description: 'Seluruh penyamar berhasil ditemukan dan dieliminasi.',
      winnerIds: players.filter((p) => p.role === 'CIVILIAN').map((p) => p.id),
    };
  }

  // Impostors win when civilians can no longer outnumber them
  if (gameMode === 'MR_WHITE_ONLY') {
    if (aliveCivilians.length <= aliveMrWhite.length || alive.length <= 2) {
      return {
        type: 'MR_WHITE',
        label: 'Mr. White Menang',
        description: 'Mr. White berhasil bertahan hingga akhir tanpa terungkap.',
        winnerIds: players.filter((p) => p.role === 'MR_WHITE').map((p) => p.id),
      };
    }
    return null;
  }

  if (aliveCivilians.length <= aliveImpostors.length || aliveCivilians.length <= 1) {
    const label =
      aliveUndercover.length > 0 && aliveMrWhite.length > 0
        ? 'Tim Penyamar Menang'
        : aliveUndercover.length > 0
          ? 'Undercover Menang'
          : 'Mr. White Menang';
    return {
      type: 'IMPOSTORS',
      label,
      description: 'Penyamar berhasil menguasai jumlah suara dan mengalahkan Warga.',
      winnerIds: players.filter((p) => p.role !== 'CIVILIAN').map((p) => p.id),
    };
  }

  return null;
}

/** Update a PlayerStats object after a finished match */
export function applyMatchToStats(
  current: PlayerStats | undefined,
  role: Role,
  isWinner: boolean,
): PlayerStats {
  const base: PlayerStats = { ...EMPTY_STATS, ...(current || {}) };
  base.totalGames += 1;
  if (isWinner) base.wins += 1;
  else base.losses += 1;

  if (role === 'CIVILIAN') {
    base.civilianPlayed = (base.civilianPlayed || 0) + 1;
    if (isWinner) base.civilianWins += 1;
  } else if (role === 'UNDERCOVER') {
    base.undercoverPlayed = (base.undercoverPlayed || 0) + 1;
    if (isWinner) base.undercoverWins += 1;
  } else if (role === 'MR_WHITE') {
    base.mrWhitePlayed = (base.mrWhitePlayed || 0) + 1;
    if (isWinner) base.mrWhiteWins += 1;
  }
  return base;
}

export function getFavoriteRole(stats: PlayerStats): string {
  const counts: Array<[string, number]> = [
    ['Warga', stats.civilianPlayed ?? stats.civilianWins],
    ['Undercover', stats.undercoverPlayed ?? stats.undercoverWins],
    ['Mr. White', stats.mrWhitePlayed ?? stats.mrWhiteWins],
  ];
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : 'Belum ada';
}
