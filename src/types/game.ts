export type Role = 'CIVILIAN' | 'UNDERCOVER' | 'MR_WHITE';

export type GameMode =
  | 'CLASSIC'
  | 'UNDERCOVER_ONLY'
  | 'MR_WHITE_ONLY'
  | 'CHAOS'
  | 'CUSTOM';

export type TieRule = 'REVOTE' | 'NO_ELIMINATION' | 'RANDOM';

export type Difficulty = 'Mudah' | 'Sedang' | 'Sulit' | 'Acak';

export type SimilarityLevel = 'Tinggi' | 'Sedang' | 'Rendah';

export type GamePhase =
  | 'IDLE'
  | 'LOBBY'
  | 'PLAYER_SETUP'
  | 'ROLE_DISTRIBUTION'
  | 'ROLE_REVEAL'
  | 'DISCUSSION'
  | 'VOTING'
  | 'VOTE_RESULT'
  | 'ELIMINATION'
  | 'MR_WHITE_GUESS'
  | 'GAME_OVER';

export type AppScreen =
  | 'SPLASH'
  | 'AUTH'
  | 'ONBOARDING'
  | 'MENU'
  | 'SETUP'
  | 'GAME'
  | 'ONLINE'
  | 'HOW_TO_PLAY'
  | 'GAME_MODES'
  | 'CATEGORIES'
  | 'STATISTICS'
  | 'STUDIO_AI'
  | 'SETTINGS'
  | 'ABOUT';

export type WinnerType = 'CIVILIAN' | 'IMPOSTORS' | 'MR_WHITE' | 'DRAW';

export interface PlayerStats {
  totalGames: number;
  wins: number;
  losses: number;
  civilianWins: number;
  undercoverWins: number;
  mrWhiteWins: number;
  civilianPlayed?: number;
  undercoverPlayed?: number;
  mrWhitePlayed?: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  avatarColor: string;
  createdAt: number;
  updatedAt: number;
  stats: PlayerStats;
}

export interface SavedPlayer {
  id: string;
  name: string;
  avatarColor: string;
  createdAt: number;
  stats: PlayerStats;
}

export interface WordPair {
  id: string;
  civilianWord: string;
  undercoverWord: string;
  category: string;
  difficulty: 'Mudah' | 'Sedang' | 'Sulit';
  similarity: SimilarityLevel;
  isCustom?: boolean;
  createdAt?: number;
}

export interface GamePlayer {
  id: string;
  savedPlayerId?: string;
  name: string;
  avatarColor: string;
  role: Role;
  secretWord: string | null;
  isAlive: boolean;
  hasVoted: boolean;
  hasRevealed: boolean;
  turnOrderIndex: number;
  eliminatedRound?: number;
  eliminatedBy?: 'VOTE' | 'GUESS_FAIL' | 'LEFT';
  isHost?: boolean;
  isReady?: boolean;
}

export interface Vote {
  voterId: string;
  targetId: string;
  round: number;
  timestamp: number;
}

export interface VoteResultSummary {
  round: number;
  counts: Record<string, number>;
  totalVotes: number;
  tiedPlayerIds: string[];
  eliminatedPlayerId: string | null;
  wasTie: boolean;
  resolution: 'NORMAL' | 'REVOTE' | 'NO_ELIMINATION' | 'RANDOM';
  votes: Vote[];
}

export interface GameSettings {
  gameMode: GameMode;
  undercoverCount: number;
  mrWhiteEnabled: boolean;
  mrWhiteCount: number;
  discussionRounds: number;
  tieRule: TieRule;
  category: string;
  difficulty: Difficulty;
  discussionTimerSec: number;
  votingTimerSec: number;
  revealDurationSec: number;
  allowSelfVote: boolean;
  revealRoleOnElimination: boolean;
  allowSkipClue: boolean;
  specialRolesChaos: boolean;
}

export interface GameWinnerInfo {
  type: WinnerType;
  label: string;
  description: string;
  winnerIds: string[];
  mrWhiteGuess?: {
    playerId: string;
    playerName: string;
    guessedWord: string;
    correct: boolean;
  };
}

export interface GameSession {
  id: string;
  players: GamePlayer[];
  currentPhase: GamePhase;
  currentRound: number;
  totalDiscussionRounds: number;
  civilianWord: string;
  undercoverWord: string;
  wordPairId: string;
  category: string;
  difficulty: 'Mudah' | 'Sedang' | 'Sulit';
  turnOrder: string[]; // player IDs
  activeRevealIndex: number;
  revealCardOpen: boolean;
  revealHandover: boolean;
  activeSpeakerIndex: number;
  activeVoterIndex: number;
  revoteCandidateIds: string[] | null;
  currentRoundVotes: Vote[];
  votingHistory: VoteResultSummary[];
  lastVoteResult: VoteResultSummary | null;
  pendingEliminatedId: string | null;
  gameMode: GameMode;
  settings: GameSettings;
  winner: GameWinnerInfo | null;
  createdAt: number;
  endedAt?: number;
  isOnline?: boolean;
  roomCode?: string;
}

export interface GameHistoryRecord {
  id: string;
  createdAt: number;
  endedAt: number;
  durationSec: number;
  totalRounds: number;
  gameMode: GameMode;
  category: string;
  civilianWord: string;
  undercoverWord: string;
  winner: GameWinnerInfo;
  players: Array<{
    id: string;
    name: string;
    avatarColor: string;
    role: Role;
    isAlive: boolean;
    isWinner: boolean;
  }>;
  votingHistory: VoteResultSummary[];
  isOnline?: boolean;
  roomCode?: string;
}

export interface AppSettings {
  soundEnabled: boolean;
  vibrationEnabled: boolean;
  animationIntensity: 'normal' | 'subtle' | 'off';
  theme: 'dark' | 'light';
  defaultDiscussionTimerSec: number;
  defaultVotingTimerSec: number;
  defaultRevealDurationSec: number;
  defaultTieRule: TieRule;
  defaultRevealRoleOnElimination: boolean;
  defaultAllowSelfVote: boolean;
  defaultAllowSkipClue: boolean;
  customWallpaperUrl?: string | null;
  onboardingCompleted?: boolean;
}

/* Online Multi-Device RTDB structures */
export interface OnlineRoomMeta {
  roomCode: string;
  hostUid: string;
  hostName: string;
  status: 'LOBBY' | 'PLAYING' | 'FINISHED';
  settings: GameSettings;
  createdAt: number;
  updatedAt: number;
}

export interface OnlinePlayerPublic {
  uid: string;
  name: string;
  avatarColor: string;
  isAlive: boolean;
  isReady: boolean;
  isHost: boolean;
  hasVoted: boolean;
  hasConfirmedReveal?: boolean;
  mrWhiteGuess?: string | null;
  turnOrderIndex: number;
  joinedAt: number;
  eliminatedRound?: number;
  revealedRole?: Role;
}

export interface OnlinePrivateIdentity {
  role: Role;
  secretWord: string | null;
}

export interface OnlineHostSecrets {
  civilianWord: string;
  undercoverWord: string;
  roles: Record<string, Role>;
}

export type DiscussionCommMode = 'VOICE' | 'CHAT';

export interface OnlineClueMessage {
  id: string;
  turnKey: string;
  round: number;
  senderUid: string;
  senderName: string;
  avatarColor: string;
  text: string;
  timestamp: number;
}

export interface OnlineRepeatRequest {
  requesterUid: string;
  requesterName: string;
  count: number; // max 2 per turn
  timestamp: number;
}

export interface OnlineRoomState {
  phase: GamePhase;
  currentRound: number;
  totalDiscussionRounds?: number;
  discussionCommMode?: DiscussionCommMode;
  revealOrder?: string[];
  activeRevealIndex?: number;
  turnOrder: string[];
  activeSpeakerIndex: number;
  timerEndAt: number | null;
  revoteCandidateIds: string[] | null;
  category: string;
  difficulty: 'Mudah' | 'Sedang' | 'Sulit';
  lastVoteResult: VoteResultSummary | null;
  votingHistory: VoteResultSummary[];
  pendingEliminatedUid: string | null;
  lastMrWhiteWrongGuess?: { playerName: string; guessedWord: string } | null;
  winner: GameWinnerInfo | null;
  revealedCivilianWord?: string;
  revealedUndercoverWord?: string;
  revealedRoles?: Record<string, Role>;
  startedAt?: number;
  endedAt?: number;
}

export interface OnlineRoomSnapshot {
  meta: OnlineRoomMeta;
  players: Record<string, OnlinePlayerPublic>;
  state: OnlineRoomState;
  votes?: Record<string, Record<string, { targetUid: string; timestamp: number }>>;
}

export const AVATAR_COLORS = [
  '#3B82F6', // Electric Blue
  '#6366F1', // Indigo
  '#8B5CF6', // Violet
  '#0EA5E9', // Sky
  '#14B8A6', // Teal
  '#10B981', // Emerald
  '#F59E0B', // Amber
  '#F97316', // Orange
  '#EF4444', // Crimson
  '#EC4899', // Rose
  '#64748B', // Slate
  '#A855F7', // Purple
] as const;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  soundEnabled: true,
  vibrationEnabled: true,
  animationIntensity: 'normal',
  theme: 'dark',
  defaultDiscussionTimerSec: 60,
  defaultVotingTimerSec: 45,
  defaultRevealDurationSec: 12,
  defaultTieRule: 'REVOTE',
  defaultRevealRoleOnElimination: true,
  defaultAllowSelfVote: false,
  defaultAllowSkipClue: true,
  customWallpaperUrl: null,
  onboardingCompleted: false,
};

export const DEFAULT_GAME_SETTINGS: GameSettings = {
  gameMode: 'CLASSIC',
  undercoverCount: 1,
  mrWhiteEnabled: true,
  mrWhiteCount: 1,
  discussionRounds: 1,
  tieRule: 'REVOTE',
  category: 'Acak',
  difficulty: 'Acak',
  discussionTimerSec: 60,
  votingTimerSec: 45,
  revealDurationSec: 12,
  allowSelfVote: false,
  revealRoleOnElimination: true,
  allowSkipClue: true,
  specialRolesChaos: false,
};

export const EMPTY_STATS: PlayerStats = {
  totalGames: 0,
  wins: 0,
  losses: 0,
  civilianWins: 0,
  undercoverWins: 0,
  mrWhiteWins: 0,
  civilianPlayed: 0,
  undercoverPlayed: 0,
  mrWhitePlayed: 0,
};
