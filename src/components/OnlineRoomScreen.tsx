import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  LogIn,
  Play,
  Plus,
  QrCode,
  Trophy,
  Users,
  Vote as VoteIcon,
} from 'lucide-react';
import {
  assignOnlinePrivateIdentities,
  clearOnlineVotesForRound,
  createOnlineRoom,
  fetchOnlinePrivateIdentityForReveal,
  getFirebaseErrorMessage,
  joinOnlineRoom,
  leaveOnlineRoom,
  submitOnlineVote,
  subscribeMyPrivateIdentity,
  subscribeOnlineRoom,
  updateOnlinePlayerPublic,
  updateOnlinePlayerReady,
  updateOnlineRoomMeta,
  updateOnlineRoomState,
} from '../firebase/database';
import {
  calculateVoteResult,
  createGameSession,
  evaluateWinCondition,
  getModeDisplayName,
  getRecommendedRoles,
  getRoleDisplayName,
  isMrWhiteGuessCorrect,
} from '../engine/gameEngine';
import { WORD_CATEGORIES } from '../data/wordDatabase';
import {
  DEFAULT_GAME_SETTINGS,
  type GameHistoryRecord,
  type GameMode,
  type GameSettings,
  type OnlinePrivateIdentity,
  type OnlineRoomSnapshot,
  type Role,
  type UserProfile,
  type Vote,
  type WordPair,
} from '../types/game';
import {
  playCardFlip,
  playClick,
  playElimination,
  playError,
  playVictory,
  playVote,
} from '../utils/audio';

interface OnlineRoomScreenProps {
  profile: UserProfile;
  customWords: WordPair[];
  usedWordIds: string[];
  initialRoomCode?: string | null;
  onBack: () => void;
  onSaveOnlineHistory: (record: GameHistoryRecord, myRole: Role, isWinner: boolean) => void;
}

export function OnlineRoomScreen({
  profile,
  customWords,
  usedWordIds,
  initialRoomCode,
  onBack,
  onSaveOnlineHistory,
}: OnlineRoomScreenProps) {
  const [activeCode, setActiveCode] = useState<string | null>(
    initialRoomCode ? initialRoomCode.toUpperCase() : null,
  );
  const [joinInput, setJoinInput] = useState(initialRoomCode?.toUpperCase() || '');
  const [room, setRoom] = useState<OnlineRoomSnapshot | null>(null);
  const [myIdentity, setMyIdentity] = useState<OnlinePrivateIdentity | null>(null);
  const [identityVisible, setIdentityVisible] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedVoteUid, setSelectedVoteUid] = useState<string | null>(null);
  const [mrWhiteGuess, setMrWhiteGuess] = useState('');
  const [historySavedKey, setHistorySavedKey] = useState<string | null>(null);
  const [hostSettings, setHostSettings] = useState<GameSettings>({ ...DEFAULT_GAME_SETTINGS });

  // Subscribe to room snapshot + MY private identity node
  useEffect(() => {
    if (!activeCode) {
      setRoom(null);
      setMyIdentity(null);
      return;
    }
    const unsubRoom = subscribeOnlineRoom(
      activeCode,
      (snap) => {
        if (!snap) {
          setError('Ruang telah ditutup oleh host.');
          setActiveCode(null);
          return;
        }
        setRoom(snap);
      },
      (err) => {
        setError(getFirebaseErrorMessage(err));
      },
    );
    const unsubPriv = subscribeMyPrivateIdentity(activeCode, profile.uid, (id) => {
      setMyIdentity(id);
    });
    return () => {
      unsubRoom();
      unsubPriv();
    };
  }, [activeCode, profile.uid]);

  // Generate real scannable QR code for the active room
  useEffect(() => {
    if (!activeCode) {
      setQrDataUrl(null);
      return;
    }
    const joinUrl = `${window.location.origin}${window.location.pathname}?room=${activeCode}`;
    void QRCode.toDataURL(joinUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#0B0F17', light: '#FFFFFF' },
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(null));
  }, [activeCode]);

  const playersList = useMemo(() => {
    if (!room) return [];
    return Object.values(room.players).sort((a, b) => a.turnOrderIndex - b.turnOrderIndex);
  }, [room]);

  const isHost = Boolean(room && room.meta.hostUid === profile.uid);
  const me = room?.players[profile.uid];
  const alivePlayers = playersList.filter((p) => p.isAlive);
  const roundKey = room
    ? `r${room.state.currentRound}${room.state.revoteCandidateIds ? '_re' : ''}`
    : 'r0';
  const currentRoundVotesObj = room?.votes?.[roundKey] || {};
  const voteCount = Object.keys(currentRoundVotesObj).length;

  // Save finished online match to user's own account history once
  useEffect(() => {
    if (!room || room.state.phase !== 'GAME_OVER' || !room.state.winner) return;
    const key = `${room.meta.roomCode}_${room.state.endedAt || 0}`;
    if (historySavedKey === key) return;
    const rolesMap = room.state.revealedRoles || {};
    const myRole = rolesMap[profile.uid] || myIdentity?.role;
    if (!myRole) return;

    const record: GameHistoryRecord = {
      id: `onl_${room.meta.roomCode}_${Date.now().toString(36)}`,
      createdAt: room.state.startedAt || room.meta.createdAt,
      endedAt: room.state.endedAt || Date.now(),
      durationSec: Math.max(
        1,
        Math.round(((room.state.endedAt || Date.now()) - (room.state.startedAt || room.meta.createdAt)) / 1000),
      ),
      totalRounds: room.state.currentRound,
      gameMode: room.meta.settings.gameMode,
      category: room.state.category,
      civilianWord: room.state.revealedCivilianWord || '',
      undercoverWord: room.state.revealedUndercoverWord || '',
      winner: room.state.winner,
      players: playersList.map((p) => ({
        id: p.uid,
        name: p.name,
        avatarColor: p.avatarColor,
        role: rolesMap[p.uid] || 'CIVILIAN',
        isAlive: p.isAlive,
        isWinner: room.state.winner!.winnerIds.includes(p.uid),
      })),
      votingHistory: room.state.votingHistory || [],
      isOnline: true,
      roomCode: room.meta.roomCode,
    };
    setHistorySavedKey(key);
    onSaveOnlineHistory(record, myRole, room.state.winner.winnerIds.includes(profile.uid));
  }, [room, profile.uid, myIdentity, playersList, historySavedKey, onSaveOnlineHistory]);

  const handleCreateRoom = async () => {
    playClick();
    setError(null);
    setLoading(true);
    try {
      const code = await createOnlineRoom({ hostProfile: profile, settings: hostSettings });
      setActiveCode(code);
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setLoading(false);
    }
  };

  const handleJoinRoom = async () => {
    playClick();
    setError(null);
    const code = joinInput.trim().toUpperCase();
    if (code.length !== 6) {
      setError('Kode ruang harus terdiri dari 6 karakter.');
      playError();
      return;
    }
    setLoading(true);
    try {
      await joinOnlineRoom({
        roomCode: code,
        uid: profile.uid,
        name: profile.displayName,
        avatarColor: profile.avatarColor,
      });
      setActiveCode(code);
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (!activeCode) return;
    playClick();
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleLeave = async () => {
    playClick();
    if (activeCode) {
      await leaveOnlineRoom(activeCode, profile.uid, isHost).catch(() => {});
    }
    setActiveCode(null);
    setRoom(null);
    setMyIdentity(null);
  };

  const handleHostStartGame = async () => {
    if (!room || !isHost) return;
    playClick();
    setError(null);
    if (playersList.length < 3) {
      setError('Minimal 3 pemain untuk memulai permainan online.');
      playError();
      return;
    }

    const rec = getRecommendedRoles(playersList.length, room.meta.settings.gameMode);
    const effectiveSettings: GameSettings = {
      ...room.meta.settings,
      undercoverCount:
        room.meta.settings.gameMode === 'CUSTOM'
          ? room.meta.settings.undercoverCount
          : rec.undercoverCount,
      mrWhiteEnabled:
        room.meta.settings.gameMode === 'CUSTOM'
          ? room.meta.settings.mrWhiteEnabled
          : rec.mrWhiteEnabled,
      mrWhiteCount:
        room.meta.settings.gameMode === 'CUSTOM'
          ? room.meta.settings.mrWhiteCount
          : rec.mrWhiteCount,
    };

    try {
      const built = createGameSession({
        players: playersList.map((p) => ({
          id: p.uid,
          name: p.name,
          avatarColor: p.avatarColor,
          isHost: p.isHost,
        })),
        settings: effectiveSettings,
        usedWordIds,
        customWords,
      });

      const identities: Record<string, OnlinePrivateIdentity> = {};
      for (const gp of built.players) {
        identities[gp.id] = { role: gp.role, secretWord: gp.secretWord };
      }

      // Write private roles under rooms/${code}/private/${uid}
      await assignOnlinePrivateIdentities(room.meta.roomCode, identities);
      await updateOnlineRoomMeta(room.meta.roomCode, {
        status: 'PLAYING',
        settings: effectiveSettings,
      });
      await updateOnlineRoomState(room.meta.roomCode, {
        phase: 'DISCUSSION',
        currentRound: 1,
        turnOrder: built.turnOrder,
        activeSpeakerIndex: 0,
        timerEndAt: Date.now() + effectiveSettings.discussionTimerSec * 1000,
        revoteCandidateIds: null,
        category: built.category,
        difficulty: built.difficulty,
        lastVoteResult: null,
        votingHistory: [],
        pendingEliminatedUid: null,
        winner: null,
        revealedCivilianWord: built.civilianWord,
        revealedUndercoverWord: built.undercoverWord,
        startedAt: Date.now(),
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    }
  };

  const handleHostNextSpeaker = async () => {
    if (!room || !isHost) return;
    playClick();
    const aliveOrder = room.state.turnOrder.filter((uid) => room.players[uid]?.isAlive);
    const nextIdx = room.state.activeSpeakerIndex + 1;
    if (nextIdx >= aliveOrder.length) {
      await clearOnlineVotesForRound(
        room.meta.roomCode,
        `r${room.state.currentRound}`,
        playersList.map((p) => p.uid),
      );
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'VOTING',
        activeSpeakerIndex: 0,
        revoteCandidateIds: null,
        timerEndAt: Date.now() + room.meta.settings.votingTimerSec * 1000,
      });
    } else {
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        activeSpeakerIndex: nextIdx,
        timerEndAt: Date.now() + room.meta.settings.discussionTimerSec * 1000,
      });
    }
  };

  const handleHostGoToVoting = async () => {
    if (!room || !isHost) return;
    playClick();
    await clearOnlineVotesForRound(
      room.meta.roomCode,
      `r${room.state.currentRound}`,
      playersList.map((p) => p.uid),
    );
    await updateOnlineRoomState(room.meta.roomCode, {
      ...room.state,
      phase: 'VOTING',
      revoteCandidateIds: null,
      timerEndAt: Date.now() + room.meta.settings.votingTimerSec * 1000,
    });
  };

  const handleCastMyVote = async () => {
    if (!room || !selectedVoteUid || !me?.isAlive || me.hasVoted) return;
    playVote();
    try {
      await submitOnlineVote(room.meta.roomCode, roundKey, profile.uid, selectedVoteUid);
      setSelectedVoteUid(null);
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    }
  };

  const handleHostFinalizeVotes = async () => {
    if (!room || !isHost) return;
    playClick();
    const votes: Vote[] = Object.entries(currentRoundVotesObj).map(([voterUid, v]) => ({
      voterId: voterUid,
      targetId: v.targetUid,
      round: room.state.currentRound,
      timestamp: v.timestamp,
    }));

    const result = calculateVoteResult({
      votes,
      round: room.state.currentRound,
      tieRule: room.meta.settings.tieRule,
      isRevote: Boolean(room.state.revoteCandidateIds),
    });

    await updateOnlineRoomState(room.meta.roomCode, {
      ...room.state,
      phase: 'VOTE_RESULT',
      lastVoteResult: result,
      votingHistory: [...(room.state.votingHistory || []), result],
      pendingEliminatedUid: result.eliminatedPlayerId,
    });
  };

  const handleHostProceedFromResult = async () => {
    if (!room || !isHost || !room.state.lastVoteResult) return;
    const res = room.state.lastVoteResult;

    if (res.resolution === 'REVOTE' && res.tiedPlayerIds.length > 1) {
      await clearOnlineVotesForRound(
        room.meta.roomCode,
        `r${room.state.currentRound}_re`,
        playersList.map((p) => p.uid),
      );
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'VOTING',
        revoteCandidateIds: res.tiedPlayerIds,
      });
      return;
    }

    if (!res.eliminatedPlayerId) {
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'DISCUSSION',
        currentRound: room.state.currentRound + 1,
        activeSpeakerIndex: 0,
        revoteCandidateIds: null,
        pendingEliminatedUid: null,
      });
      return;
    }

    playElimination();
    const elimUid = res.eliminatedPlayerId;
    const priv = await fetchOnlinePrivateIdentityForReveal(room.meta.roomCode, elimUid);
    await updateOnlinePlayerPublic(room.meta.roomCode, elimUid, {
      isAlive: false,
      eliminatedRound: room.state.currentRound,
      ...(room.meta.settings.revealRoleOnElimination && priv ? { revealedRole: priv.role } : {}),
    });

    if (priv?.role === 'MR_WHITE') {
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'MR_WHITE_GUESS',
        pendingEliminatedUid: elimUid,
      });
      return;
    }

    // Evaluate all roles on host
    const rolesMap: Record<string, Role> = {};
    for (const p of playersList) {
      const pi = await fetchOnlinePrivateIdentityForReveal(room.meta.roomCode, p.uid);
      rolesMap[p.uid] = pi?.role || 'CIVILIAN';
    }
    const evalList = playersList.map((p) => ({
      id: p.uid,
      name: p.name,
      role: rolesMap[p.uid],
      isAlive: p.uid === elimUid ? false : p.isAlive,
    }));
    const winner = evaluateWinCondition(evalList, room.meta.settings.gameMode);
    if (winner) {
      playVictory();
      await updateOnlineRoomMeta(room.meta.roomCode, { status: 'FINISHED' });
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'GAME_OVER',
        winner,
        revealedRoles: rolesMap,
        endedAt: Date.now(),
      });
    } else {
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'DISCUSSION',
        currentRound: room.state.currentRound + 1,
        activeSpeakerIndex: 0,
        revoteCandidateIds: null,
        pendingEliminatedUid: null,
      });
    }
  };

  const handleMrWhiteOnlineGuess = async () => {
    if (!room || !mrWhiteGuess.trim()) return;
    const isCorrect = isMrWhiteGuessCorrect(
      mrWhiteGuess,
      room.state.revealedCivilianWord || '',
    );
    const elimPlayer = room.players[room.state.pendingEliminatedUid || ''];

    const rolesMap: Record<string, Role> = {};
    for (const p of playersList) {
      const pi = await fetchOnlinePrivateIdentityForReveal(room.meta.roomCode, p.uid);
      rolesMap[p.uid] = pi?.role || 'CIVILIAN';
    }
    const winner = isCorrect
      ? evaluateWinCondition([], room.meta.settings.gameMode, {
          playerId: elimPlayer?.uid || profile.uid,
          playerName: elimPlayer?.name || profile.displayName,
          guessedWord: mrWhiteGuess.trim(),
        })
      : evaluateWinCondition(
          playersList.map((p) => ({
            id: p.uid,
            name: p.name,
            role: rolesMap[p.uid],
            isAlive: p.isAlive,
          })),
          room.meta.settings.gameMode,
        );

    if (winner) {
      playVictory();
      await updateOnlineRoomMeta(room.meta.roomCode, { status: 'FINISHED' });
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'GAME_OVER',
        winner,
        revealedRoles: rolesMap,
        endedAt: Date.now(),
      });
    } else {
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'DISCUSSION',
        currentRound: room.state.currentRound + 1,
        activeSpeakerIndex: 0,
        pendingEliminatedUid: null,
      });
    }
  };

  /* ---------------- RENDER: JOIN OR CREATE ---------------- */
  if (!activeCode || !room) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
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
            <h1 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Ruang Online Multi-Perangkat
            </h1>
            <div className="w-11" />
          </div>
        </header>

        <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Join room */}
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-5">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Gabung Ruang
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Masukkan 6 karakter kode ruang yang dibagikan host.
                </p>
                <input
                  type="text"
                  value={joinInput}
                  onChange={(e) => setJoinInput(e.target.value.toUpperCase().slice(0, 6))}
                  placeholder="KODE6X"
                  className="mt-5 w-full min-h-[54px] px-4 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-center font-mono text-2xl font-bold tracking-[0.28em] text-slate-900 dark:text-white uppercase focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
                />
              </div>
              <button
                type="button"
                disabled={loading || joinInput.trim().length !== 6}
                onClick={() => void handleJoinRoom()}
                className="w-full min-h-[50px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
                <span>Gabung Ruang</span>
              </button>
            </div>

            {/* Create room */}
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-5">
              <div>
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  Buat Ruang Baru
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Dapatkan kode unik dan QR code untuk mengundang teman secara realtime.
                </p>

                <div className="mt-4 space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Mode
                    </label>
                    <select
                      value={hostSettings.gameMode}
                      onChange={(e) =>
                        setHostSettings((s) => ({ ...s, gameMode: e.target.value as GameMode }))
                      }
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                    >
                      <option value="CLASSIC">Klasik</option>
                      <option value="UNDERCOVER_ONLY">Undercover Saja</option>
                      <option value="MR_WHITE_ONLY">Mr. White Saja</option>
                      <option value="CHAOS">Chaos</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Kategori Kata
                    </label>
                    <select
                      value={hostSettings.category}
                      onChange={(e) => setHostSettings((s) => ({ ...s, category: e.target.value }))}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                    >
                      {WORD_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleCreateRoom()}
                className="w-full min-h-[50px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>Buat Ruang Online</span>
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  /* ---------------- RENDER: INSIDE ONLINE ROOM ---------------- */
  const myAliveOrder = room.state.turnOrder.filter((uid) => room.players[uid]?.isAlive);
  const currentSpeakerUid =
    myAliveOrder[room.state.activeSpeakerIndex % Math.max(1, myAliveOrder.length)];
  const currentSpeaker = currentSpeakerUid ? room.players[currentSpeakerUid] : undefined;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <header className="sticky top-0 z-20 bg-[#F4F6FA]/95 dark:bg-[#0B0F17]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleLeave()}
            className="min-h-[44px] px-2 -ml-2 flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Keluar</span>
          </button>
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="flex items-center gap-2 font-mono text-sm font-bold tracking-[0.18em] text-[#3B82F6] dark:text-[#60A5FA]"
          >
            <span>{activeCode}</span>
            {copied ? <Check className="w-4 h-4 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {playersList.length} pemain
          </span>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 pb-16">
        {error && (
          <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Private Identity Card (only visible to owner UID!) */}
        {room.state.phase !== 'LOBBY' && room.state.phase !== 'GAME_OVER' && myIdentity && (
          <div className="rounded-2xl bg-gradient-to-r from-[#111D35] to-[#1A1530] border border-[#3B82F6]/40 p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-300">Identitas pribadimu (hanya terlihat olehmu)</p>
              {identityVisible ? (
                <div className="mt-1">
                  <span className="font-display text-xl font-bold text-[#93C5FD]">
                    {getRoleDisplayName(myIdentity.role)}
                  </span>
                  <span className="mx-2 text-slate-400">·</span>
                  <span className="font-display text-xl font-bold text-white">
                    {myIdentity.role === 'MR_WHITE'
                      ? 'Tanpa kata rahasia'
                      : myIdentity.secretWord}
                  </span>
                </div>
              ) : (
                <p className="mt-1 text-sm font-medium text-slate-400">
                  ••••••••••••••••
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                playCardFlip();
                setIdentityVisible((v) => !v);
              }}
              className="min-h-[44px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0 whitespace-nowrap"
            >
              {identityVisible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              <span>{identityVisible ? 'Sembunyikan' : 'Lihat Identitasku'}</span>
            </button>
          </div>
        )}

        {/* LOBBY */}
        {room.state.phase === 'LOBBY' && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center">
              <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-2">
                <QrCode className="w-4 h-4" />
                <span>Pindai untuk bergabung</span>
              </div>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR Code Ruang ${activeCode}`}
                  className="mx-auto w-48 h-48 rounded-xl bg-white p-2 border border-slate-200"
                />
              )}
              <p className="mt-4 font-mono text-3xl font-bold tracking-[0.26em] text-slate-900 dark:text-white">
                {activeCode}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Mode {getModeDisplayName(room.meta.settings.gameMode)} · {room.meta.settings.category}
              </p>
            </div>

            <div className="md:col-span-7 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#3B82F6]" />
                  <span>Pemain di Lobi ({playersList.length}/20)</span>
                </h2>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {playersList.map((p) => (
                  <div key={p.uid} className="py-2.5 flex items-center gap-3">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {p.name}
                        {p.isHost && (
                          <span className="ml-2 text-xs text-[#3B82F6]">· Host</span>
                        )}
                      </p>
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        p.isReady ? 'text-[#10B981]' : 'text-slate-400'
                      }`}
                    >
                      {p.isReady ? 'Siap' : 'Menunggu'}
                    </span>
                  </div>
                ))}
              </div>

              {isHost ? (
                <button
                  type="button"
                  disabled={playersList.length < 3}
                  onClick={() => void handleHostStartGame()}
                  className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>
                    {playersList.length < 3
                      ? `Butuh ${3 - playersList.length} pemain lagi`
                      : 'Mulai Permainan'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    void updateOnlinePlayerReady(activeCode, profile.uid, !(me?.isReady ?? false))
                  }
                  className={`w-full min-h-[50px] rounded-xl font-semibold text-sm ${
                    me?.isReady
                      ? 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                      : 'bg-[#10B981] text-white'
                  }`}
                >
                  {me?.isReady ? 'Batal Siap' : 'Saya Siap'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* DISCUSSION */}
        {room.state.phase === 'DISCUSSION' && (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center space-y-5">
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Ronde Diskusi {room.state.currentRound} · Kategori {room.state.category}
            </p>
            {currentSpeaker && (
              <div>
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl mx-auto"
                  style={{ backgroundColor: currentSpeaker.avatarColor }}
                >
                  {currentSpeaker.name.slice(0, 1).toUpperCase()}
                </div>
                <h2 className="mt-3 font-display text-3xl font-bold text-slate-900 dark:text-white">
                  {currentSpeaker.name}
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Sedang giliran memberikan satu petunjuk verbal.
                </p>
              </div>
            )}

            {isHost ? (
              <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => void handleHostNextSpeaker()}
                  className="min-h-[48px] px-6 rounded-xl bg-[#3B82F6] text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <span>Giliran Berikutnya</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleHostGoToVoting()}
                  className="min-h-[48px] px-6 rounded-xl bg-[#8B5CF6] text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <VoteIcon className="w-4 h-4" />
                  <span>Mulai Voting</span>
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-400">
                Host akan memindahkan giliran &amp; memulai voting.
              </p>
            )}
          </div>
        )}

        {/* VOTING */}
        {room.state.phase === 'VOTING' && (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {room.state.revoteCandidateIds ? 'Voting Ulang' : 'Pemungutan Suara'}
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {voteCount}/{alivePlayers.length} memilih
              </span>
            </div>

            {!me?.isAlive ? (
              <p className="text-sm text-slate-500">
                Kamu telah tereliminasi dan tidak dapat memilih.
              </p>
            ) : me.hasVoted ? (
              <div className="py-6 text-center">
                <Check className="w-10 h-10 text-[#10B981] mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Suaramu sudah terkirim secara rahasia!
                </p>
                <p className="text-xs text-slate-500 mt-1">Menunggu pemain lain selesai memilih...</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {alivePlayers
                    .filter((p) =>
                      room.state.revoteCandidateIds
                        ? room.state.revoteCandidateIds.includes(p.uid)
                        : true,
                    )
                    .map((cand) => {
                      const isSelf = cand.uid === profile.uid;
                      const disabled = isSelf && !room.meta.settings.allowSelfVote;
                      return (
                        <button
                          key={cand.uid}
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            playClick();
                            setSelectedVoteUid(cand.uid);
                          }}
                          className={`min-h-[54px] px-3.5 rounded-xl border flex items-center gap-3 text-left ${
                            selectedVoteUid === cand.uid
                              ? 'bg-[#8B5CF6]/15 border-[#8B5CF6]'
                              : disabled
                                ? 'opacity-40 cursor-not-allowed bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800'
                                : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <div
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0"
                            style={{ backgroundColor: cand.avatarColor }}
                          >
                            {cand.name.slice(0, 1).toUpperCase()}
                          </div>
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {cand.name}
                          </span>
                        </button>
                      );
                    })}
                </div>
                <button
                  type="button"
                  disabled={!selectedVoteUid}
                  onClick={() => void handleCastMyVote()}
                  className="w-full min-h-[50px] rounded-xl bg-[#8B5CF6] disabled:opacity-45 text-white font-semibold text-sm"
                >
                  Kirim Suara
                </button>
              </>
            )}

            {isHost && (
              <button
                type="button"
                disabled={voteCount === 0}
                onClick={() => void handleHostFinalizeVotes()}
                className="w-full min-h-[48px] rounded-xl bg-[#3B82F6] disabled:opacity-45 text-white font-semibold text-sm"
              >
                Tutup Voting &amp; Hitung Hasil ({voteCount}/{alivePlayers.length})
              </button>
            )}
          </div>
        )}

        {/* VOTE RESULT */}
        {room.state.phase === 'VOTE_RESULT' && room.state.lastVoteResult && (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white text-center">
              Hasil Voting Ronde {room.state.lastVoteResult.round}
            </h2>
            <div className="space-y-3">
              {Object.entries(room.state.lastVoteResult.counts)
                .sort((a, b) => b[1] - a[1])
                .map(([uid, count]) => (
                  <div key={uid} className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-900 dark:text-white">
                      {room.players[uid]?.name || 'Pemain'}
                    </span>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {count} suara
                    </span>
                  </div>
                ))}
            </div>
            {isHost && (
              <button
                type="button"
                onClick={() => void handleHostProceedFromResult()}
                className="w-full min-h-[50px] rounded-xl bg-[#3B82F6] text-white font-semibold text-sm"
              >
                Lanjutkan
              </button>
            )}
          </div>
        )}

        {/* MR WHITE GUESS */}
        {room.state.phase === 'MR_WHITE_GUESS' && (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center space-y-4">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Kesempatan Terakhir Mr. White
            </h2>
            {room.state.pendingEliminatedUid === profile.uid ? (
              <>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Kamu ditemukan! Tebak kata rahasia Warga sekarang.
                </p>
                <input
                  type="text"
                  value={mrWhiteGuess}
                  onChange={(e) => setMrWhiteGuess(e.target.value)}
                  placeholder="Ketik kata Warga..."
                  className="w-full min-h-[48px] px-4 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-center text-base font-semibold text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleMrWhiteOnlineGuess()}
                  className="w-full min-h-[50px] rounded-xl bg-[#8B5CF6] text-white font-semibold text-sm"
                >
                  Kirim Tebakan
                </button>
              </>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Menunggu {room.players[room.state.pendingEliminatedUid || '']?.name} menebak kata Warga...
              </p>
            )}
          </div>
        )}

        {/* GAME OVER */}
        {room.state.phase === 'GAME_OVER' && room.state.winner && (
          <div className="rounded-3xl bg-gradient-to-b from-[#111D35] to-[#0E1420] border border-[#3B82F6]/40 p-7 text-center text-white space-y-5">
            <Trophy className="w-12 h-12 text-[#60A5FA] mx-auto" />
            <h2 className="font-display text-3xl font-bold">{room.state.winner.label}</h2>
            <p className="text-sm text-slate-300">{room.state.winner.description}</p>
            <div className="grid grid-cols-2 gap-4 pt-4 border-t border-white/10">
              <div>
                <p className="text-xs text-slate-400">Kata Warga</p>
                <p className="font-display font-bold text-lg text-[#93C5FD]">
                  {room.state.revealedCivilianWord}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Kata Undercover</p>
                <p className="font-display font-bold text-lg text-[#C4B5FD]">
                  {room.state.revealedUndercoverWord}
                </p>
              </div>
            </div>
            <div className="pt-4 border-t border-white/10 text-left space-y-2">
              {playersList.map((p) => (
                <div key={p.uid} className="flex items-center justify-between text-sm">
                  <span>{p.name}</span>
                  <span className="text-xs text-slate-300">
                    {room.state.revealedRoles?.[p.uid]
                      ? getRoleDisplayName(room.state.revealedRoles[p.uid])
                      : '-'}
                  </span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void handleLeave()}
              className="w-full min-h-[50px] rounded-xl bg-[#3B82F6] text-white font-semibold text-sm"
            >
              Kembali ke Menu Utama
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
