import {
  ref,
  set,
  get,
  update,
  remove,
  push,
  onValue,
  onChildAdded,
  type Unsubscribe,
} from 'firebase/database';
import { rtdb } from './config';
import {
  AVATAR_COLORS,
  DEFAULT_APP_SETTINGS,
  EMPTY_STATS,
  type AppSettings,
  type GameHistoryRecord,
  type GameSession,
  type OnlineClueMessage,
  type OnlineHostSecrets,
  type OnlinePrivateIdentity,
  type OnlineRepeatRequest,
  type OnlineRoomMeta,
  type OnlineRoomSnapshot,
  type OnlineRoomState,
  type OnlinePlayerPublic,
  type SavedPlayer,
  type UserProfile,
  type WordPair,
} from '../types/game';

/** Clean Indonesian error message mapper for Firebase Auth & RTDB errors */
export function getFirebaseErrorMessage(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  switch (code) {
    case 'auth/email-already-in-use':
      return 'Email ini sudah terdaftar. Silakan masuk atau gunakan email lain.';
    case 'auth/invalid-email':
      return 'Format email tidak valid.';
    case 'auth/weak-password':
      return 'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Email atau kata sandi tidak cocok.';
    case 'auth/too-many-requests':
      return 'Terlalu banyak percobaan gagal. Tunggu beberapa saat lalu coba lagi.';
    case 'auth/network-request-failed':
      return 'Gagal terhubung ke jaringan. Periksa koneksi internet Anda.';
    case 'auth/operation-not-allowed':
      return 'Metode login ini belum diaktifkan di Firebase Console (Authentication → Sign-in method).';
    case 'auth/popup-closed-by-user':
      return 'Proses masuk dibatalkan.';
    case 'auth/popup-blocked':
      return 'Jendela popup diblokir oleh browser. Izinkan popup untuk melanjutkan.';
    case 'auth/unauthorized-domain':
      return 'Domain aplikasi belum diizinkan di Firebase Authentication → Authorized domains. Gunakan Daftar/Masuk dengan Email atau tambahkan domain ini di Firebase Console.';
    default:
      break;
  }

  if (lower.includes('permission_denied') || lower.includes('permission denied')) {
    return 'Akses database ditolak (PERMISSION_DENIED). Periksa aturan keamanan Firebase Realtime Database Anda.';
  }
  if (lower.includes('network') || lower.includes('offline')) {
    return 'Tidak dapat terhubung ke Firebase Realtime Database. Periksa koneksi Anda.';
  }
  return msg || 'Terjadi kesalahan saat berkomunikasi dengan server.';
}

/** Recommended RTDB Security Rules (isolated per user UID + room privacy) */
export const RECOMMENDED_RTDB_RULES = `{
  "rules": {
    "users": {
      "$uid": {
        ".read": "auth != null && auth.uid === $uid",
        ".write": "auth != null && auth.uid === $uid"
      }
    },
    "rooms": {
      "$roomCode": {
        "meta": {
          ".read": "auth != null",
          ".write": "auth != null && (!data.exists() || data.child('hostUid').val() === auth.uid)"
        },
        "players": {
          ".read": "auth != null && (root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid || root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists())",
          "$playerUid": {
            ".write": "auth != null && (auth.uid === $playerUid || root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid)"
          }
        },
        "state": {
          ".read": "auth != null && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()",
          ".write": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid"
        },
        "votes": {
          ".read": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid",
          ".write": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid",
          "$round": {
            "$voterUid": {
              ".write": "auth != null && auth.uid === $voterUid && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()"
            }
          }
        },
        "private": {
          "$playerUid": {
            ".read": "auth != null && auth.uid === $playerUid && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()",
            ".write": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid"
          }
        },
        "hostSecrets": {
          ".read": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid",
          ".write": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid"
        },
        "clues": {
          ".read": "auth != null && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()",
          ".write": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid",
          "$clueId": {
            ".write": "auth != null && !data.exists() && newData.child('senderUid').val() === auth.uid && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()"
          }
        },
        "repeatRequests": {
          ".read": "auth != null && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()",
          ".write": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid",
          "$turnKey": {
            "$requesterUid": {
              ".write": "auth != null && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists() && (auth.uid === $requesterUid || root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid)"
            }
          }
        },
        "webrtc": {
          ".read": "auth != null && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()",
          ".write": "auth != null && root.child('rooms/' + $roomCode + '/meta/hostUid').val() === auth.uid",
          "$turnKey": {
            ".write": "auth != null && root.child('rooms/' + $roomCode + '/players/' + auth.uid).exists()"
          }
        }
      }
    }
  }
}`;

function sanitizeForRtdb<T>(value: T): T {
  // Firebase RTDB rejects `undefined` values anywhere in payloads
  return JSON.parse(JSON.stringify(value)) as T;
}

/* ---------------- USER PROFILE ---------------- */

export async function ensureUserProfile(params: {
  uid: string;
  email: string;
  displayName?: string;
  avatarColor?: string;
}): Promise<UserProfile> {
  const profileRef = ref(rtdb, `users/${params.uid}/profile`);
  const snap = await get(profileRef);
  if (snap.exists()) {
    const existing = snap.val() as UserProfile;
    const normalized: UserProfile = {
      ...existing,
      uid: params.uid,
      email: params.email || existing.email,
      displayName: params.displayName?.trim() || existing.displayName || params.email.split('@')[0] || 'Pemain',
      avatarColor: existing.avatarColor || params.avatarColor || AVATAR_COLORS[0],
      stats: { ...EMPTY_STATS, ...(existing.stats || {}) },
      updatedAt: Date.now(),
    };
    return normalized;
  }

  const now = Date.now();
  const profile: UserProfile = {
    uid: params.uid,
    email: params.email,
    displayName:
      params.displayName?.trim() || params.email.split('@')[0] || 'Pemain',
    avatarColor: params.avatarColor || AVATAR_COLORS[Math.floor(Math.random() * AVATAR_COLORS.length)],
    createdAt: now,
    updatedAt: now,
    stats: { ...EMPTY_STATS },
  };
  await set(profileRef, sanitizeForRtdb(profile));
  return profile;
}

export function subscribeUserProfile(
  uid: string,
  cb: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  return onValue(
    ref(rtdb, `users/${uid}/profile`),
    (snap) => {
      if (!snap.exists()) {
        cb(null);
        return;
      }
      const data = snap.val() as UserProfile;
      cb({
        ...data,
        stats: { ...EMPTY_STATS, ...(data.stats || {}) },
      });
    },
    (err) => onError?.(err),
  );
}

export async function updateUserProfile(
  uid: string,
  patch: Partial<Pick<UserProfile, 'displayName' | 'avatarColor' | 'stats'>>,
): Promise<void> {
  await update(ref(rtdb, `users/${uid}/profile`), sanitizeForRtdb({
    ...patch,
    updatedAt: Date.now(),
  }));
}

/* ---------------- APP SETTINGS ---------------- */

export function subscribeAppSettings(
  uid: string,
  cb: (settings: AppSettings) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `users/${uid}/settings`), (snap) => {
    if (!snap.exists()) {
      cb({ ...DEFAULT_APP_SETTINGS });
      return;
    }
    cb({ ...DEFAULT_APP_SETTINGS, ...(snap.val() as Partial<AppSettings>) });
  });
}

export async function saveAppSettings(
  uid: string,
  settings: Partial<AppSettings>,
): Promise<void> {
  await update(ref(rtdb, `users/${uid}/settings`), sanitizeForRtdb(settings));
}

/* ---------------- SAVED PLAYERS (PASS-AND-PLAY ROSTER) ---------------- */

export function subscribeSavedPlayers(
  uid: string,
  cb: (players: SavedPlayer[]) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `users/${uid}/players`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const obj = snap.val() as Record<string, SavedPlayer>;
    const list = Object.values(obj)
      .map((p) => ({ ...p, stats: { ...EMPTY_STATS, ...(p.stats || {}) } }))
      .sort((a, b) => a.createdAt - b.createdAt);
    cb(list);
  });
}

export async function saveSavedPlayer(
  uid: string,
  player: SavedPlayer,
): Promise<void> {
  await set(ref(rtdb, `users/${uid}/players/${player.id}`), sanitizeForRtdb(player));
}

export async function deleteSavedPlayer(
  uid: string,
  playerId: string,
): Promise<void> {
  await remove(ref(rtdb, `users/${uid}/players/${playerId}`));
}

/* ---------------- ACTIVE SESSION PERSISTENCE ---------------- */

export async function saveActiveSession(
  uid: string,
  session: GameSession | null,
): Promise<void> {
  const sessionRef = ref(rtdb, `users/${uid}/activeSession`);
  if (!session) {
    await remove(sessionRef);
    return;
  }
  await set(sessionRef, sanitizeForRtdb(session));
}

export async function loadActiveSession(uid: string): Promise<GameSession | null> {
  const snap = await get(ref(rtdb, `users/${uid}/activeSession`));
  return snap.exists() ? (snap.val() as GameSession) : null;
}

export function subscribeActiveSession(
  uid: string,
  cb: (session: GameSession | null) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `users/${uid}/activeSession`), (snap) => {
    cb(snap.exists() ? (snap.val() as GameSession) : null);
  });
}

/* ---------------- GAME HISTORY ---------------- */

export function subscribeGameHistory(
  uid: string,
  cb: (history: GameHistoryRecord[]) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `users/${uid}/history`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const obj = snap.val() as Record<string, GameHistoryRecord>;
    const list = Object.values(obj).sort((a, b) => b.endedAt - a.endedAt);
    cb(list);
  });
}

export async function saveGameHistory(
  uid: string,
  record: GameHistoryRecord,
): Promise<void> {
  await set(ref(rtdb, `users/${uid}/history/${record.id}`), sanitizeForRtdb(record));
}

export async function deleteGameHistory(
  uid: string,
  recordId: string,
): Promise<void> {
  await remove(ref(rtdb, `users/${uid}/history/${recordId}`));
}

/* ---------------- CUSTOM WORDS & USED WORDS ---------------- */

export function subscribeCustomWords(
  uid: string,
  cb: (words: WordPair[]) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `users/${uid}/customWords`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const obj = snap.val() as Record<string, WordPair>;
    const list = Object.values(obj).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    cb(list);
  });
}

export async function saveCustomWord(uid: string, pair: WordPair): Promise<void> {
  await set(ref(rtdb, `users/${uid}/customWords/${pair.id}`), sanitizeForRtdb({
    ...pair,
    isCustom: true,
    createdAt: pair.createdAt || Date.now(),
  }));
}

export async function deleteCustomWord(uid: string, wordId: string): Promise<void> {
  await remove(ref(rtdb, `users/${uid}/customWords/${wordId}`));
}

export function subscribeUsedWordIds(
  uid: string,
  cb: (ids: string[]) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `users/${uid}/usedWords`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const val = snap.val();
    if (Array.isArray(val)) cb(val.filter((x) => typeof x === 'string'));
    else if (typeof val === 'object' && val !== null) cb(Object.keys(val));
    else cb([]);
  });
}

export async function markWordUsed(uid: string, wordId: string): Promise<void> {
  await set(ref(rtdb, `users/${uid}/usedWords/${wordId}`), Date.now());
}

export async function resetUserAllData(uid: string): Promise<void> {
  const userRoot = ref(rtdb, `users/${uid}`);
  const snap = await get(ref(rtdb, `users/${uid}/profile`));
  const existingProfile = snap.exists() ? (snap.val() as UserProfile) : null;
  await remove(userRoot);
  if (existingProfile) {
    await set(ref(rtdb, `users/${uid}/profile`), sanitizeForRtdb({
      ...existingProfile,
      stats: { ...EMPTY_STATS },
      updatedAt: Date.now(),
    }));
  }
}

/* ---------------- ONLINE MULTI-DEVICE ROOMS ---------------- */

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  const arr = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < 6; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < 6; i++) {
    code += chars[arr[i] % chars.length];
  }
  return code;
}

export async function createOnlineRoom(params: {
  hostProfile: UserProfile;
  settings: OnlineRoomMeta['settings'];
}): Promise<string> {
  const roomCode = generateRoomCode();
  const now = Date.now();

  const meta: OnlineRoomMeta = {
    roomCode,
    hostUid: params.hostProfile.uid,
    hostName: params.hostProfile.displayName,
    status: 'LOBBY',
    settings: params.settings,
    createdAt: now,
    updatedAt: now,
  };

  const hostPlayer: OnlinePlayerPublic = {
    uid: params.hostProfile.uid,
    name: params.hostProfile.displayName,
    avatarColor: params.hostProfile.avatarColor,
    isAlive: true,
    isReady: true,
    isHost: true,
    hasVoted: false,
    hasConfirmedReveal: false,
    turnOrderIndex: 0,
    joinedAt: now,
  };

  const state: OnlineRoomState = {
    phase: 'LOBBY',
    currentRound: 0,
    turnOrder: [params.hostProfile.uid],
    activeSpeakerIndex: 0,
    timerEndAt: null,
    revoteCandidateIds: null,
    category: params.settings.category,
    difficulty: 'Sedang',
    lastVoteResult: null,
    votingHistory: [],
    pendingEliminatedUid: null,
    winner: null,
  };

  await set(ref(rtdb, `rooms/${roomCode}`), sanitizeForRtdb({
    meta,
    players: { [params.hostProfile.uid]: hostPlayer },
    state,
  }));
  return roomCode;
}

export async function joinOnlineRoom(params: {
  roomCode: string;
  uid: string;
  name: string;
  avatarColor: string;
}): Promise<void> {
  const cleanCode = params.roomCode.trim().toUpperCase();
  if (cleanCode.length !== 6) {
    throw new Error('Kode ruang harus terdiri dari 6 karakter.');
  }
  const metaSnap = await get(ref(rtdb, `rooms/${cleanCode}/meta`));
  if (!metaSnap.exists()) {
    throw new Error(`Ruang "${cleanCode}" tidak ditemukan.`);
  }
  const meta = metaSnap.val() as OnlineRoomMeta;
  const existingSnap = await get(ref(rtdb, `rooms/${cleanCode}/players/${params.uid}`));
  if (meta.status !== 'LOBBY' && !existingSnap.exists()) {
    throw new Error('Permainan di ruang ini sudah dimulai.');
  }
  const playersSnap = await get(ref(rtdb, `rooms/${cleanCode}/players`));
  const playerCount = playersSnap.exists() ? Object.keys(playersSnap.val()).length : 0;
  if (!existingSnap.exists() && playerCount >= 20) {
    throw new Error('Ruang sudah penuh (maksimal 20 pemain).');
  }

  const player: OnlinePlayerPublic = existingSnap.exists()
    ? {
        ...(existingSnap.val() as OnlinePlayerPublic),
        name: params.name.trim() || 'Pemain',
        avatarColor: params.avatarColor,
      }
    : {
        uid: params.uid,
        name: params.name.trim() || 'Pemain',
        avatarColor: params.avatarColor,
        isAlive: true,
        isReady: false,
        isHost: meta.hostUid === params.uid,
        hasVoted: false,
        hasConfirmedReveal: false,
        turnOrderIndex: playerCount,
        joinedAt: Date.now(),
      };

  await set(ref(rtdb, `rooms/${cleanCode}/players/${params.uid}`), sanitizeForRtdb(player));
}

export function subscribeOnlineRoom(
  roomCode: string,
  cb: (snapshot: OnlineRoomSnapshot | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  // Subscribe to each public child node separately so strict RTDB rules on
  // `private`, `hostSecrets`, and `votes` never trigger PERMISSION_DENIED.
  let meta: OnlineRoomMeta | null = null;
  let players: Record<string, OnlinePlayerPublic> = {};
  let state: OnlineRoomState | null = null;
  let metaLoaded = false;
  let stateLoaded = false;

  const emit = () => {
    if (!metaLoaded) return;
    if (!meta) {
      cb(null);
      return;
    }
    if (!stateLoaded || !state) return;
    cb({
      meta,
      players,
      state,
      votes: {},
    });
  };

  const unsubMeta = onValue(
    ref(rtdb, `rooms/${roomCode}/meta`),
    (snap) => {
      metaLoaded = true;
      meta = snap.exists() ? (snap.val() as OnlineRoomMeta) : null;
      emit();
    },
    (err) => onError?.(err),
  );

  const unsubPlayers = onValue(
    ref(rtdb, `rooms/${roomCode}/players`),
    (snap) => {
      players = snap.exists() ? (snap.val() as Record<string, OnlinePlayerPublic>) : {};
      emit();
    },
    (err) => onError?.(err),
  );

  const unsubState = onValue(
    ref(rtdb, `rooms/${roomCode}/state`),
    (snap) => {
      stateLoaded = true;
      state = snap.exists() ? (snap.val() as OnlineRoomState) : null;
      emit();
    },
    (err) => onError?.(err),
  );

  return () => {
    unsubMeta();
    unsubPlayers();
    unsubState();
  };
}

export function subscribeMyPrivateIdentity(
  roomCode: string,
  uid: string,
  cb: (identity: OnlinePrivateIdentity | null) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `rooms/${roomCode}/private/${uid}`), (snap) => {
    cb(snap.exists() ? (snap.val() as OnlinePrivateIdentity) : null);
  });
}

export async function updateOnlinePlayerReady(
  roomCode: string,
  uid: string,
  isReady: boolean,
): Promise<void> {
  await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), { isReady });
}

export async function updateOnlineRoomMeta(
  roomCode: string,
  patch: Partial<OnlineRoomMeta>,
): Promise<void> {
  await update(ref(rtdb, `rooms/${roomCode}/meta`), sanitizeForRtdb({
    ...patch,
    updatedAt: Date.now(),
  }));
}

export async function updateOnlineRoomState(
  roomCode: string,
  state: OnlineRoomState,
): Promise<void> {
  await set(ref(rtdb, `rooms/${roomCode}/state`), sanitizeForRtdb(state));
}

export async function assignOnlinePrivateIdentities(
  roomCode: string,
  identities: Record<string, OnlinePrivateIdentity>,
): Promise<void> {
  await set(ref(rtdb, `rooms/${roomCode}/private`), sanitizeForRtdb(identities));
}

export async function saveOnlineHostSecrets(
  roomCode: string,
  secrets: OnlineHostSecrets,
): Promise<void> {
  await set(ref(rtdb, `rooms/${roomCode}/hostSecrets`), sanitizeForRtdb(secrets));
}

export async function loadOnlineHostSecrets(
  roomCode: string,
): Promise<OnlineHostSecrets | null> {
  const snap = await get(ref(rtdb, `rooms/${roomCode}/hostSecrets`));
  return snap.exists() ? (snap.val() as OnlineHostSecrets) : null;
}

export async function confirmOnlineRoleReveal(
  roomCode: string,
  uid: string,
): Promise<void> {
  await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), {
    hasConfirmedReveal: true,
  });
}

export async function submitOnlineMrWhiteGuess(
  roomCode: string,
  uid: string,
  guess: string,
): Promise<void> {
  await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), {
    mrWhiteGuess: guess.trim(),
  });
}

export async function resetOnlinePlayersForNewGame(
  roomCode: string,
  playerUids: string[],
  hostUid: string,
): Promise<void> {
  const updates: Record<string, unknown> = {};
  for (const uid of playerUids) {
    updates[`rooms/${roomCode}/players/${uid}/isAlive`] = true;
    updates[`rooms/${roomCode}/players/${uid}/hasVoted`] = false;
    updates[`rooms/${roomCode}/players/${uid}/hasConfirmedReveal`] = false;
    updates[`rooms/${roomCode}/players/${uid}/mrWhiteGuess`] = null;
    updates[`rooms/${roomCode}/players/${uid}/eliminatedRound`] = null;
    updates[`rooms/${roomCode}/players/${uid}/revealedRole`] = null;
    updates[`rooms/${roomCode}/players/${uid}/isReady`] = uid === hostUid;
  }
  updates[`rooms/${roomCode}/votes`] = null;
  updates[`rooms/${roomCode}/private`] = null;
  updates[`rooms/${roomCode}/hostSecrets`] = null;
  updates[`rooms/${roomCode}/clues`] = null;
  updates[`rooms/${roomCode}/repeatRequests`] = null;
  updates[`rooms/${roomCode}/webrtc`] = null;
  await update(ref(rtdb), updates);
}

export async function updateOnlinePlayerPublic(
  roomCode: string,
  uid: string,
  patch: { [K in keyof OnlinePlayerPublic]?: OnlinePlayerPublic[K] | null },
): Promise<void> {
  // Pass through nulls explicitly so RTDB deletes cleared keys (e.g. eliminatedRound)
  const clean: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(patch)) {
    if (val === undefined) continue;
    clean[key] = val === null ? null : sanitizeForRtdb(val);
  }
  if (Object.keys(clean).length === 0) return;
  await update(ref(rtdb, `rooms/${roomCode}/players/${uid}`), clean);
}

export async function loadOnlineVotesForRound(
  roomCode: string,
  roundKey: string,
): Promise<Record<string, { targetUid: string; timestamp: number }>> {
  const snap = await get(ref(rtdb, `rooms/${roomCode}/votes/${roundKey}`));
  return snap.exists()
    ? (snap.val() as Record<string, { targetUid: string; timestamp: number }>)
    : {};
}

export async function submitOnlineVote(
  roomCode: string,
  roundKey: string,
  voterUid: string,
  targetUid: string,
): Promise<void> {
  await set(ref(rtdb, `rooms/${roomCode}/votes/${roundKey}/${voterUid}`), {
    targetUid,
    timestamp: Date.now(),
  });
  await update(ref(rtdb, `rooms/${roomCode}/players/${voterUid}`), {
    hasVoted: true,
  });
}

export async function clearOnlineVotesForRound(
  roomCode: string,
  roundKey: string,
  playerUids: string[],
): Promise<void> {
  await remove(ref(rtdb, `rooms/${roomCode}/votes/${roundKey}`));
  const updates: Record<string, unknown> = {};
  for (const uid of playerUids) {
    updates[`rooms/${roomCode}/players/${uid}/hasVoted`] = false;
  }
  await update(ref(rtdb), updates);
}

export async function leaveOnlineRoom(
  roomCode: string,
  uid: string,
  isHost: boolean,
): Promise<void> {
  if (isHost) {
    await remove(ref(rtdb, `rooms/${roomCode}`));
  } else {
    await remove(ref(rtdb, `rooms/${roomCode}/players/${uid}`));
    await remove(ref(rtdb, `rooms/${roomCode}/private/${uid}`));
  }
}

export async function fetchOnlinePrivateIdentityForReveal(
  roomCode: string,
  playerUid: string,
): Promise<OnlinePrivateIdentity | null> {
  const snap = await get(ref(rtdb, `rooms/${roomCode}/private/${playerUid}`));
  return snap.exists() ? (snap.val() as OnlinePrivateIdentity) : null;
}

/* ---------------- ONLINE DISCUSSION: CLUE CHAT, REPEAT REQUESTS & WEBRTC ---------------- */

export async function sendOnlineClueMessage(
  roomCode: string,
  msg: Omit<OnlineClueMessage, 'id'>,
): Promise<void> {
  const listRef = ref(rtdb, `rooms/${roomCode}/clues`);
  const newRef = push(listRef);
  await set(
    newRef,
    sanitizeForRtdb({
      ...msg,
      id: newRef.key || `${Date.now()}`,
      text: msg.text.trim().slice(0, 280),
    }),
  );
}

export function subscribeOnlineClues(
  roomCode: string,
  cb: (messages: OnlineClueMessage[]) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `rooms/${roomCode}/clues`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    const obj = snap.val() as Record<string, OnlineClueMessage>;
    const list = Object.values(obj).sort((a, b) => a.timestamp - b.timestamp);
    cb(list);
  });
}

export async function sendOnlineRepeatRequest(
  roomCode: string,
  turnKey: string,
  requesterUid: string,
  requesterName: string,
  nextCount: number,
): Promise<void> {
  const safeCount = Math.min(2, Math.max(1, nextCount));
  await set(
    ref(rtdb, `rooms/${roomCode}/repeatRequests/${turnKey}/${requesterUid}`),
    sanitizeForRtdb({
      requesterUid,
      requesterName,
      count: safeCount,
      timestamp: Date.now(),
    }),
  );
}

export function subscribeOnlineRepeatRequests(
  roomCode: string,
  turnKey: string,
  cb: (requests: Record<string, OnlineRepeatRequest>) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `rooms/${roomCode}/repeatRequests/${turnKey}`), (snap) => {
    if (!snap.exists()) {
      cb({});
      return;
    }
    cb(snap.val() as Record<string, OnlineRepeatRequest>);
  });
}

export async function clearOnlineWebRtcTurn(
  roomCode: string,
  turnKey: string,
): Promise<void> {
  await remove(ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}`)).catch(() => {});
}

export async function publishWebRtcSessionState(
  roomCode: string,
  turnKey: string,
  speakerUid: string,
  active: boolean,
): Promise<void> {
  await set(ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/speaker`), {
    uid: speakerUid,
    active,
    updatedAt: Date.now(),
  });
}

export function subscribeWebRtcSpeakerState(
  roomCode: string,
  turnKey: string,
  cb: (state: { uid: string; active: boolean; updatedAt: number } | null) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/speaker`), (snap) => {
    cb(
      snap.exists()
        ? (snap.val() as { uid: string; active: boolean; updatedAt: number })
        : null,
    );
  });
}

export async function clearWebRtcPeerSignaling(
  roomCode: string,
  turnKey: string,
  listenerUid: string,
): Promise<void> {
  const updates: Record<string, null> = {
    [`rooms/${roomCode}/webrtc/${turnKey}/offers/${listenerUid}`]: null,
    [`rooms/${roomCode}/webrtc/${turnKey}/answers/${listenerUid}`]: null,
    [`rooms/${roomCode}/webrtc/${turnKey}/candidates/s_${listenerUid}`]: null,
    [`rooms/${roomCode}/webrtc/${turnKey}/candidates/l_${listenerUid}`]: null,
  };
  await update(ref(rtdb), updates).catch(() => {});
}

export async function publishWebRtcOffer(
  roomCode: string,
  turnKey: string,
  listenerUid: string,
  offer: RTCSessionDescriptionInit,
  offerId?: string,
): Promise<void> {
  await set(
    ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/offers/${listenerUid}`),
    sanitizeForRtdb({
      type: offer.type,
      sdp: offer.sdp,
      offerId: offerId || `${Date.now()}`,
      ts: Date.now(),
    }),
  );
}

export function subscribeWebRtcOfferForListener(
  roomCode: string,
  turnKey: string,
  listenerUid: string,
  cb: (offer: { type: RTCSdpType; sdp: string; offerId?: string; ts: number } | null) => void,
): Unsubscribe {
  return onValue(
    ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/offers/${listenerUid}`),
    (snap) => {
      cb(
        snap.exists()
          ? (snap.val() as { type: RTCSdpType; sdp: string; offerId?: string; ts: number })
          : null,
      );
    },
  );
}

export async function publishWebRtcAnswer(
  roomCode: string,
  turnKey: string,
  listenerUid: string,
  answer: RTCSessionDescriptionInit,
  offerId?: string,
): Promise<void> {
  await set(
    ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/answers/${listenerUid}`),
    sanitizeForRtdb({
      type: answer.type,
      sdp: answer.sdp,
      offerId: offerId || `${Date.now()}`,
      ts: Date.now(),
    }),
  );
}

export function subscribeWebRtcAnswerForSpeaker(
  roomCode: string,
  turnKey: string,
  listenerUid: string,
  cb: (answer: { type: RTCSdpType; sdp: string; offerId?: string; ts: number } | null) => void,
): Unsubscribe {
  return onValue(
    ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/answers/${listenerUid}`),
    (snap) => {
      cb(
        snap.exists()
          ? (snap.val() as { type: RTCSdpType; sdp: string; offerId?: string; ts: number })
          : null,
      );
    },
  );
}

export async function publishWebRtcCandidate(
  roomCode: string,
  turnKey: string,
  channelKey: string,
  candidate: RTCIceCandidateInit,
  offerId?: string,
): Promise<void> {
  const candRef = push(
    ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/candidates/${channelKey}`),
  );
  await set(
    candRef,
    sanitizeForRtdb({
      ...candidate,
      ...(offerId ? { offerId } : {}),
    }),
  );
}

export function subscribeWebRtcCandidates(
  roomCode: string,
  turnKey: string,
  channelKey: string,
  cb: (candidate: RTCIceCandidateInit & { offerId?: string }) => void,
): Unsubscribe {
  return onChildAdded(
    ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/candidates/${channelKey}`),
    (snap) => {
      if (snap.exists()) {
        cb(snap.val() as RTCIceCandidateInit & { offerId?: string });
      }
    },
  );
}

export async function publishWebRtcListenerJoin(
  roomCode: string,
  turnKey: string,
  listenerUid: string,
): Promise<void> {
  await set(
    ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/listeners/${listenerUid}`),
    Date.now(),
  );
}

export function subscribeWebRtcListeners(
  roomCode: string,
  turnKey: string,
  cb: (listenerUids: string[]) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/listeners`), (snap) => {
    if (!snap.exists()) {
      cb([]);
      return;
    }
    cb(Object.keys(snap.val() as Record<string, number>));
  });
}

export function subscribeWebRtcListenerMap(
  roomCode: string,
  turnKey: string,
  cb: (listeners: Record<string, number>) => void,
): Unsubscribe {
  return onValue(ref(rtdb, `rooms/${roomCode}/webrtc/${turnKey}/listeners`), (snap) => {
    if (!snap.exists()) {
      cb({});
      return;
    }
    cb(snap.val() as Record<string, number>);
  });
}
