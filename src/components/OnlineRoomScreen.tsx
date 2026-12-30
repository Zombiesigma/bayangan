import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Link2,
  Loader2,
  LogIn,
  Play,
  Plus,
  QrCode,
  RotateCcw,
  ShieldAlert,
  Trophy,
  Users,
  UserX,
  Vote as VoteIcon,
} from 'lucide-react';
import {
  assignOnlinePrivateIdentities,
  clearOnlineVotesForRound,
  clearOnlineWebRtcTurn,
  confirmOnlineRoleReveal,
  createOnlineRoom,
  getFirebaseErrorMessage,
  joinOnlineRoom,
  leaveOnlineRoom,
  loadOnlineHostSecrets,
  loadOnlineVotesForRound,
  resetOnlinePlayersForNewGame,
  saveOnlineHostSecrets,
  submitOnlineMrWhiteGuess,
  submitOnlineVote,
  subscribeMyPrivateIdentity,
  subscribeOnlineRoom,
  updateOnlinePlayerPublic,
  updateOnlinePlayerReady,
  updateOnlineRoomMeta,
  updateOnlineRoomState,
} from '../firebase/database';
import { DiscussionCommPanel } from './DiscussionCommPanel';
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
  type DiscussionCommMode,
  type GameHistoryRecord,
  type GameMode,
  type GameSettings,
  type OnlinePrivateIdentity,
  type OnlineRoomSnapshot,
  type Role,
  type TieRule,
  type UserProfile,
  type Vote,
  type WordPair,
} from '../types/game';
import {
  playCardFlip,
  playCardHide,
  playClick,
  playElimination,
  playError,
  playRoleReveal,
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

  // Strict local reveal card state (resets on every turn change)
  const [revealCardOpen, setRevealCardOpen] = useState(false);
  const [hasFlippedThisTurn, setHasFlippedThisTurn] = useState(false);
  const [peekReminderOpen, setPeekReminderOpen] = useState(false);

  // UI helpers
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedVoteUid, setSelectedVoteUid] = useState<string | null>(null);
  const [mrWhiteGuessInput, setMrWhiteGuessInput] = useState('');
  const [mrWhiteSubmitting, setMrWhiteSubmitting] = useState(false);
  const [historySavedKey, setHistorySavedKey] = useState<string | null>(null);
  const [timerRemainingSec, setTimerRemainingSec] = useState(0);
  const [hostSettings, setHostSettings] = useState<GameSettings>({ ...DEFAULT_GAME_SETTINGS });

  const lastHandledGuessRef = useRef<string | null>(null);

  // Auto-join if opened with ?room=CODE query parameter
  const autoJoinedRef = useRef(false);
  useEffect(() => {
    if (!initialRoomCode || autoJoinedRef.current) return;
    autoJoinedRef.current = true;
    const code = initialRoomCode.trim().toUpperCase();
    if (code.length !== 6) return;
    void (async () => {
      try {
        setLoading(true);
        await joinOnlineRoom({
          roomCode: code,
          uid: profile.uid,
          name: profile.displayName,
          avatarColor: profile.avatarColor,
        });
        setActiveCode(code);
      } catch (err) {
        setError(getFirebaseErrorMessage(err));
        setActiveCode(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [initialRoomCode, profile.uid, profile.displayName, profile.avatarColor]);

  // Subscribe to public room snapshot + ONLY my own private identity node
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

  // Generate scannable QR code for the active room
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

  // Reset local reveal/peek card states whenever phase or activeRevealIndex changes
  useEffect(() => {
    setRevealCardOpen(false);
    setHasFlippedThisTurn(false);
    setPeekReminderOpen(false);
  }, [room?.state.phase, room?.state.activeRevealIndex]);

  // Synced countdown timer for Discussion & Voting
  useEffect(() => {
    const endAt = room?.state.timerEndAt;
    if (!endAt) {
      setTimerRemainingSec(0);
      return;
    }
    const update = () => {
      setTimerRemainingSec(Math.max(0, Math.ceil((endAt - Date.now()) / 1000)));
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [room?.state.timerEndAt]);

  const playersList = useMemo(() => {
    if (!room) return [];
    return Object.values(room.players).sort((a, b) => a.turnOrderIndex - b.turnOrderIndex);
  }, [room]);

  const isHost = Boolean(room && room.meta.hostUid === profile.uid);
  const me = room?.players[profile.uid];
  const alivePlayers = playersList.filter((p) => p.isAlive);

  const revealOrder = room?.state.revealOrder || playersList.map((p) => p.uid);
  const activeRevealIndex = room?.state.activeRevealIndex ?? 0;
  const activeRevealUid = revealOrder[activeRevealIndex] || null;
  const activeRevealPlayer = activeRevealUid ? room?.players[activeRevealUid] : undefined;
  const isMyRevealTurn = Boolean(
    room?.state.phase === 'ROLE_REVEAL' && activeRevealUid === profile.uid,
  );
  const isLastRevealPlayer = activeRevealIndex >= revealOrder.length - 1;
  const nextRevealUid = !isLastRevealPlayer ? revealOrder[activeRevealIndex + 1] : null;
  const nextRevealPlayer = nextRevealUid ? room?.players[nextRevealUid] : undefined;

  const roundKey = room
    ? `r${room.state.currentRound}${room.state.revoteCandidateIds ? '_re' : ''}`
    : 'r0';
  const voteCount = alivePlayers.filter((p) => p.hasVoted).length;
  const allAliveVoted = alivePlayers.length > 0 && voteCount >= alivePlayers.length;

  // Save finished online match to MY account history once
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
        Math.round(
          ((room.state.endedAt || Date.now()) - (room.state.startedAt || room.meta.createdAt)) /
            1000,
        ),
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

  // Host automatically evaluates Mr. White's submitted guess when detected
  useEffect(() => {
    if (!room || !isHost || room.state.phase !== 'MR_WHITE_GUESS') return;
    const targetUid = room.state.pendingEliminatedUid;
    if (!targetUid) return;
    const targetPlayer = room.players[targetUid];
    const submittedGuess = targetPlayer?.mrWhiteGuess?.trim();
    if (!submittedGuess) return;

    const handleKey = `${targetUid}_${room.state.currentRound}_${submittedGuess}`;
    if (lastHandledGuessRef.current === handleKey) return;
    lastHandledGuessRef.current = handleKey;

    void (async () => {
      try {
        const secrets = await loadOnlineHostSecrets(room.meta.roomCode);
        if (!secrets) {
          setError('Data rahasia host tidak ditemukan.');
          return;
        }
        const correct = isMrWhiteGuessCorrect(submittedGuess, secrets.civilianWord);
        const evalList = playersList.map((p) => ({
          id: p.uid,
          name: p.name,
          role: secrets.roles[p.uid] || 'CIVILIAN',
          isAlive: p.isAlive,
        }));

        if (correct) {
          const winner = evaluateWinCondition(evalList, room.meta.settings.gameMode, {
            playerId: targetUid,
            playerName: targetPlayer.name,
            guessedWord: submittedGuess,
          });
          playVictory();
          await updateOnlineRoomMeta(room.meta.roomCode, { status: 'FINISHED' });
          await updateOnlineRoomState(room.meta.roomCode, {
            ...room.state,
            phase: 'GAME_OVER',
            winner,
            revealedCivilianWord: secrets.civilianWord,
            revealedUndercoverWord: secrets.undercoverWord,
            revealedRoles: secrets.roles,
            endedAt: Date.now(),
          });
          return;
        }

        // Wrong guess: check normal win condition
        const winner = evaluateWinCondition(evalList, room.meta.settings.gameMode);
        if (winner) {
          playVictory();
          await updateOnlineRoomMeta(room.meta.roomCode, { status: 'FINISHED' });
          await updateOnlineRoomState(room.meta.roomCode, {
            ...room.state,
            phase: 'GAME_OVER',
            winner: {
              ...winner,
              mrWhiteGuess: {
                playerId: targetUid,
                playerName: targetPlayer.name,
                guessedWord: submittedGuess,
                correct: false,
              },
            },
            revealedCivilianWord: secrets.civilianWord,
            revealedUndercoverWord: secrets.undercoverWord,
            revealedRoles: secrets.roles,
            endedAt: Date.now(),
          });
        } else {
          // Clear guess & continue discussion
          await updateOnlinePlayerPublic(room.meta.roomCode, targetUid, {
            mrWhiteGuess: null,
          });
          await updateOnlineRoomState(room.meta.roomCode, {
            ...room.state,
            phase: 'DISCUSSION',
            currentRound: room.state.currentRound + 1,
            activeSpeakerIndex: 0,
            timerEndAt: Date.now() + room.meta.settings.discussionTimerSec * 1000,
            pendingEliminatedUid: null,
            lastMrWhiteWrongGuess: {
              playerName: targetPlayer.name,
              guessedWord: submittedGuess,
            },
          });
        }
      } catch (err) {
        setError(getFirebaseErrorMessage(err));
      }
    })();
  }, [room, isHost, playersList]);

  /* ---------------- LOBBY HANDLERS ---------------- */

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

  const handleCopy = async (text: string, type: 'code' | 'link') => {
    playClick();
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'code') {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 1800);
      }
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
    onBack();
  };

  const handleUpdateLobbySetting = async (patch: Partial<GameSettings>) => {
    if (!room || !isHost) return;
    playClick();
    try {
      await updateOnlineRoomMeta(room.meta.roomCode, {
        settings: { ...room.meta.settings, ...patch },
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
    }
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

    setActionBusy(true);
    lastHandledGuessRef.current = null;
    try {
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
      const rolesMap: Record<string, Role> = {};
      for (const gp of built.players) {
        identities[gp.id] = { role: gp.role, secretWord: gp.secretWord };
        rolesMap[gp.id] = gp.role;
      }

      // Reset player reveal/vote states for the new round (null deletes stale keys in RTDB)
      for (const p of playersList) {
        await updateOnlinePlayerPublic(room.meta.roomCode, p.uid, {
          isAlive: true,
          hasVoted: false,
          hasConfirmedReveal: false,
          mrWhiteGuess: null,
          revealedRole: null,
          eliminatedRound: null,
        });
      }

      // Store secrets isolated strictly per UID and host-only node
      await assignOnlinePrivateIdentities(room.meta.roomCode, identities);
      await saveOnlineHostSecrets(room.meta.roomCode, {
        civilianWord: built.civilianWord,
        undercoverWord: built.undercoverWord,
        roles: rolesMap,
      });

      await updateOnlineRoomMeta(room.meta.roomCode, {
        status: 'PLAYING',
        settings: effectiveSettings,
      });

      // Start at STRICT TURN-BY-TURN ROLE_REVEAL (not directly to Discussion!)
      const orderedRevealUids = playersList.map((p) => p.uid);
      await updateOnlineRoomState(room.meta.roomCode, {
        phase: 'ROLE_REVEAL',
        currentRound: 1,
        totalDiscussionRounds: effectiveSettings.discussionRounds,
        revealOrder: orderedRevealUids,
        activeRevealIndex: 0,
        turnOrder: built.turnOrder,
        activeSpeakerIndex: 0,
        timerEndAt: null,
        revoteCandidateIds: null,
        category: built.category,
        difficulty: built.difficulty,
        lastVoteResult: null,
        votingHistory: [],
        pendingEliminatedUid: null,
        lastMrWhiteWrongGuess: null,
        winner: null,
        startedAt: Date.now(),
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  /* ---------------- PHASE 1: TURN-BY-TURN ROLE REVEAL HANDLERS ---------------- */

  const handleOpenMyRevealCard = () => {
    if (!isMyRevealTurn || !myIdentity) return;
    playCardFlip();
    window.setTimeout(() => playRoleReveal(myIdentity.role), 130);
    setRevealCardOpen(true);
    setHasFlippedThisTurn(true);
  };

  const handleConfirmMyRevealDone = async () => {
    if (!room || !isMyRevealTurn) return;
    playCardHide();
    setRevealCardOpen(false);
    setActionBusy(true);
    try {
      await confirmOnlineRoleReveal(room.meta.roomCode, profile.uid);
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  const handleHostAdvanceRevealTurn = async () => {
    if (!room || !isHost) return;
    playClick();
    setActionBusy(true);
    try {
      if (isLastRevealPlayer) {
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          phase: 'DISCUSSION',
          currentRound: 1,
          activeSpeakerIndex: 0,
          timerEndAt: Date.now() + room.meta.settings.discussionTimerSec * 1000,
        });
      } else {
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          phase: 'ROLE_REVEAL',
          activeRevealIndex: activeRevealIndex + 1,
        });
      }
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  /* ---------------- PHASE 2: DISCUSSION HANDLERS ---------------- */

  const handleHostChangeDefaultCommMode = async (mode: DiscussionCommMode) => {
    if (!room || !isHost) return;
    if ((room.state.discussionCommMode || 'VOICE') === mode) return;
    try {
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        discussionCommMode: mode,
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
    }
  };

  const handleHostNextSpeaker = async () => {
    if (!room || !isHost || actionBusy) return;
    playClick();
    setActionBusy(true);
    setError(null);
    try {
      const aliveOrder = room.state.turnOrder.filter((uid) => room.players[uid]?.isAlive);
      const speakerIdx = room.state.activeSpeakerIndex % Math.max(1, aliveOrder.length);
      const prevSpeakerUid = aliveOrder[speakerIdx];
      if (prevSpeakerUid) {
        const prevTurnKey = `r${room.state.currentRound}_s${speakerIdx}_${prevSpeakerUid}`;
        void clearOnlineWebRtcTurn(room.meta.roomCode, prevTurnKey);
      }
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
          lastMrWhiteWrongGuess: null,
          timerEndAt: Date.now() + room.meta.settings.votingTimerSec * 1000,
        });
      } else {
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          activeSpeakerIndex: nextIdx,
          timerEndAt: Date.now() + room.meta.settings.discussionTimerSec * 1000,
        });
      }
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  const handleHostGoToVoting = async () => {
    if (!room || !isHost || actionBusy) return;
    playClick();
    setActionBusy(true);
    setError(null);
    try {
      const aliveOrder = room.state.turnOrder.filter((uid) => room.players[uid]?.isAlive);
      const speakerIdx = room.state.activeSpeakerIndex % Math.max(1, aliveOrder.length);
      const prevSpeakerUid = aliveOrder[speakerIdx];
      if (prevSpeakerUid) {
        const prevTurnKey = `r${room.state.currentRound}_s${speakerIdx}_${prevSpeakerUid}`;
        void clearOnlineWebRtcTurn(room.meta.roomCode, prevTurnKey);
      }
      await clearOnlineVotesForRound(
        room.meta.roomCode,
        `r${room.state.currentRound}`,
        playersList.map((p) => p.uid),
      );
      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'VOTING',
        revoteCandidateIds: null,
        lastMrWhiteWrongGuess: null,
        timerEndAt: Date.now() + room.meta.settings.votingTimerSec * 1000,
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  /* ---------------- PHASE 3 & 4: VOTING & RESULT HANDLERS ---------------- */

  const handleCastMyVote = async () => {
    if (!room || !selectedVoteUid || !me?.isAlive || me.hasVoted) return;
    playVote();
    setActionBusy(true);
    try {
      await submitOnlineVote(room.meta.roomCode, roundKey, profile.uid, selectedVoteUid);
      setSelectedVoteUid(null);
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  const handleHostFinalizeVotes = async () => {
    if (!room || !isHost || actionBusy) return;
    playClick();
    setActionBusy(true);
    setError(null);
    try {
      const votesObj = await loadOnlineVotesForRound(room.meta.roomCode, roundKey);
      const votes: Vote[] = Object.entries(votesObj).map(([voterUid, v]) => ({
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
        timerEndAt: null,
        lastVoteResult: result,
        votingHistory: [...(room.state.votingHistory || []), result],
        pendingEliminatedUid: result.eliminatedPlayerId,
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  const handleHostProceedFromResult = async () => {
    if (!room || !isHost || !room.state.lastVoteResult || actionBusy) return;
    const res = room.state.lastVoteResult;
    setActionBusy(true);
    setError(null);
    try {
      if (res.resolution === 'REVOTE' && res.tiedPlayerIds.length > 1) {
        playClick();
        await clearOnlineVotesForRound(
          room.meta.roomCode,
          `r${room.state.currentRound}_re`,
          playersList.map((p) => p.uid),
        );
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          phase: 'VOTING',
          revoteCandidateIds: res.tiedPlayerIds,
          timerEndAt: Date.now() + room.meta.settings.votingTimerSec * 1000,
        });
        return;
      }

      if (!res.eliminatedPlayerId) {
        playClick();
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          phase: 'DISCUSSION',
          currentRound: room.state.currentRound + 1,
          activeSpeakerIndex: 0,
          revoteCandidateIds: null,
          pendingEliminatedUid: null,
          timerEndAt: Date.now() + room.meta.settings.discussionTimerSec * 1000,
        });
        return;
      }

      playElimination();
      const elimUid = res.eliminatedPlayerId;
      const secrets = await loadOnlineHostSecrets(room.meta.roomCode);
      const elimRole = secrets?.roles[elimUid];

      await updateOnlinePlayerPublic(room.meta.roomCode, elimUid, {
        isAlive: false,
        eliminatedRound: room.state.currentRound,
        ...(room.meta.settings.revealRoleOnElimination && elimRole
          ? { revealedRole: elimRole }
          : {}),
      });

      await updateOnlineRoomState(room.meta.roomCode, {
        ...room.state,
        phase: 'ELIMINATION',
        revoteCandidateIds: null,
        pendingEliminatedUid: elimUid,
        timerEndAt: null,
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  /* ---------------- PHASE 5: ELIMINATION HANDLER ---------------- */

  const handleHostProceedFromElimination = async () => {
    if (!room || !isHost || actionBusy) return;
    setActionBusy(true);
    setError(null);
    try {
      const elimUid = room.state.pendingEliminatedUid;
      const secrets = await loadOnlineHostSecrets(room.meta.roomCode);
      if (!secrets) {
        setError('Data rahasia host tidak ditemukan.');
        return;
      }

      if (elimUid && secrets.roles[elimUid] === 'MR_WHITE') {
        playClick();
        setMrWhiteGuessInput('');
        await updateOnlinePlayerPublic(room.meta.roomCode, elimUid, {
          mrWhiteGuess: null,
        });
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          phase: 'MR_WHITE_GUESS',
        });
        return;
      }

      const evalList = playersList.map((p) => ({
        id: p.uid,
        name: p.name,
        role: secrets.roles[p.uid] || 'CIVILIAN',
        isAlive: p.isAlive,
      }));
      const winner = evaluateWinCondition(evalList, room.meta.settings.gameMode);
      if (winner) {
        playVictory();
        await updateOnlineRoomMeta(room.meta.roomCode, { status: 'FINISHED' });
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          phase: 'GAME_OVER',
          winner,
          revealedCivilianWord: secrets.civilianWord,
          revealedUndercoverWord: secrets.undercoverWord,
          revealedRoles: secrets.roles,
          endedAt: Date.now(),
        });
      } else {
        playClick();
        await updateOnlineRoomState(room.meta.roomCode, {
          ...room.state,
          phase: 'DISCUSSION',
          currentRound: room.state.currentRound + 1,
          activeSpeakerIndex: 0,
          pendingEliminatedUid: null,
          timerEndAt: Date.now() + room.meta.settings.discussionTimerSec * 1000,
        });
      }
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setActionBusy(false);
    }
  };

  /* ---------------- PHASE 6: MR WHITE SUBMIT ---------------- */

  const handleSubmitMyMrWhiteGuess = async () => {
    if (!room || !mrWhiteGuessInput.trim()) {
      setError('Masukkan tebakan kata rahasia Warga.');
      playError();
      return;
    }
    playVote();
    setMrWhiteSubmitting(true);
    try {
      await submitOnlineMrWhiteGuess(room.meta.roomCode, profile.uid, mrWhiteGuessInput.trim());
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setMrWhiteSubmitting(false);
    }
  };

  /* ---------------- PHASE 7: PLAY AGAIN (RESET TO LOBBY) ---------------- */

  const handleHostPlayAgainInRoom = async () => {
    if (!room || !isHost) return;
    playClick();
    setActionBusy(true);
    lastHandledGuessRef.current = null;
    try {
      await resetOnlinePlayersForNewGame(
        room.meta.roomCode,
        playersList.map((p) => p.uid),
        room.meta.hostUid,
      );
      await updateOnlineRoomMeta(room.meta.roomCode, { status: 'LOBBY' });
      await updateOnlineRoomState(room.meta.roomCode, {
        phase: 'LOBBY',
        currentRound: 0,
        turnOrder: playersList.map((p) => p.uid),
        activeSpeakerIndex: 0,
        timerEndAt: null,
        revoteCandidateIds: null,
        category: room.meta.settings.category,
        difficulty: 'Sedang',
        lastVoteResult: null,
        votingHistory: [],
        pendingEliminatedUid: null,
        lastMrWhiteWrongGuess: null,
        winner: null,
      });
    } catch (err) {
      setError(getFirebaseErrorMessage(err));
    } finally {
      setActionBusy(false);
    }
  };

  /* ---------------- RENDER: JOIN OR CREATE SCREEN ---------------- */
  if (!activeCode || !room) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        <header className="sticky top-0 z-20 bg-[#F4F6FA]/95 dark:bg-[#0B0F17]/95 border-b border-slate-200 dark:border-slate-800/80 pt-safe">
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

        <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6 pb-20">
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
                  Masukkan 6 karakter kode ruang dari host, atau pindai QR code.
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
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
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
                  Kamu menjadi Host yang mengatur giliran buka identitas, diskusi, dan voting.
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
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plus className="w-4 h-4" />
                )}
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
  const joinUrl = `${window.location.origin}${window.location.pathname}?room=${activeCode}`;
  const phaseLabel: Record<string, string> = {
    LOBBY: 'Lobi',
    ROLE_REVEAL: 'Bagi Identitas',
    DISCUSSION: `Diskusi Ronde ${room.state.currentRound}`,
    VOTING: room.state.revoteCandidateIds ? 'Voting Ulang' : 'Voting',
    VOTE_RESULT: 'Hasil Voting',
    ELIMINATION: 'Eliminasi',
    MR_WHITE_GUESS: 'Tebakan Mr. White',
    GAME_OVER: 'Selesai',
  };

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      <header className="sticky top-0 z-20 bg-[#F4F6FA]/95 dark:bg-[#0B0F17]/95 border-b border-slate-200 dark:border-slate-800/80 pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleLeave()}
            className="min-h-[44px] px-2 -ml-2 flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Keluar</span>
          </button>

          <div className="text-center min-w-0">
            <button
              type="button"
              onClick={() => void handleCopy(activeCode, 'code')}
              className="inline-flex items-center gap-1.5 font-mono text-sm font-bold tracking-[0.18em] text-[#3B82F6] dark:text-[#60A5FA]"
            >
              <span>{activeCode}</span>
              {copiedCode ? (
                <Check className="w-3.5 h-3.5 text-[#10B981]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {phaseLabel[room.state.phase] || room.state.phase} · {playersList.length} pemain
            </p>
          </div>

          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            {isHost ? 'Host' : 'Pemain'}
          </span>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6 pb-20">
        {error && (
          <div
            role="alert"
            className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="flex-1">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-xs underline shrink-0"
            >
              Tutup
            </button>
          </div>
        )}

        {/* ---------------- PHASE 0: LOBBY ---------------- */}
        {room.state.phase === 'LOBBY' && (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
            <div className="md:col-span-5 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 sm:p-6 text-center space-y-4">
              <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <QrCode className="w-4 h-4 shrink-0" />
                <span>Pindai atau bagikan kode ruang</span>
              </div>
              {qrDataUrl && (
                <img
                  src={qrDataUrl}
                  alt={`QR Code Ruang ${activeCode}`}
                  className="mx-auto w-44 h-44 sm:w-48 sm:h-48 max-w-full aspect-square rounded-xl bg-white p-2 border border-slate-200"
                />
              )}
              <p className="font-mono text-2xl sm:text-3xl font-bold tracking-[0.2em] sm:tracking-[0.26em] text-slate-900 dark:text-white break-all">
                {activeCode}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy(activeCode, 'code')}
                  className="min-h-[42px] px-2 sm:px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 min-w-0"
                >
                  {copiedCode ? <Check className="w-3.5 h-3.5 text-[#10B981] shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                  <span className="truncate">{copiedCode ? 'Disalin' : 'Salin Kode'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(joinUrl, 'link')}
                  className="min-h-[42px] px-2 sm:px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] sm:text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 min-w-0"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Disalin' : 'Salin Link'}</span>
                </button>
              </div>
            </div>

            <div className="md:col-span-7 space-y-5">
              {isHost && (
                <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Mode
                    </label>
                    <select
                      value={room.meta.settings.gameMode}
                      onChange={(e) =>
                        void handleUpdateLobbySetting({ gameMode: e.target.value as GameMode })
                      }
                      className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="CLASSIC">Klasik</option>
                      <option value="UNDERCOVER_ONLY">Undercover Saja</option>
                      <option value="MR_WHITE_ONLY">Mr. White Saja</option>
                      <option value="CHAOS">Chaos</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Kategori
                    </label>
                    <select
                      value={room.meta.settings.category}
                      onChange={(e) =>
                        void handleUpdateLobbySetting({ category: e.target.value })
                      }
                      className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    >
                      {WORD_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      Jika Seri
                    </label>
                    <select
                      value={room.meta.settings.tieRule}
                      onChange={(e) =>
                        void handleUpdateLobbySetting({ tieRule: e.target.value as TieRule })
                      }
                      className="w-full min-h-[40px] px-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="REVOTE">Voting ulang</option>
                      <option value="NO_ELIMINATION">Tidak eliminasi</option>
                      <option value="RANDOM">Acak</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#3B82F6]" />
                    <span>Pemain di Lobi ({playersList.length}/20)</span>
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {getModeDisplayName(room.meta.settings.gameMode)}
                  </span>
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
                          {p.uid === profile.uid && (
                            <span className="ml-1.5 text-xs text-slate-400">(kamu)</span>
                          )}
                          {p.isHost && (
                            <span className="ml-1.5 text-xs text-[#3B82F6]">· Host</span>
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
                    disabled={playersList.length < 3 || actionBusy}
                    onClick={() => void handleHostStartGame()}
                    className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-45 text-white font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    {actionBusy ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Play className="w-4 h-4 fill-current" />
                    )}
                    <span>
                      {playersList.length < 3
                        ? `Butuh ${3 - playersList.length} pemain lagi`
                        : 'Mulai Pembagian Identitas'}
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
                    {me?.isReady ? 'Batal Siap' : 'Saya Siap Bermain'}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ---------------- PHASE 1: STRICT TURN-BY-TURN PRIVATE ROLE REVEAL ---------------- */}
        {room.state.phase === 'ROLE_REVEAL' && !activeRevealPlayer && (
          <div className="max-w-xl mx-auto rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-7 text-center space-y-4">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Pemain pada giliran ini telah keluar
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isHost
                ? 'Lanjutkan ke pemain berikutnya agar permainan tetap berjalan.'
                : 'Menunggu host memindahkan giliran ke pemain berikutnya...'}
            </p>
            {isHost && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleHostAdvanceRevealTurn()}
                className="w-full min-h-[50px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                <span>
                  {isLastRevealPlayer
                    ? 'Mulai Diskusi'
                    : `Lanjut ke ${nextRevealPlayer?.name || 'Pemain Berikutnya'}`}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {room.state.phase === 'ROLE_REVEAL' && activeRevealPlayer && (
          <div className="max-w-xl mx-auto space-y-6">
            {/* Progress header */}
            <div className="text-center space-y-2">
              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                Giliran {activeRevealIndex + 1} dari {revealOrder.length}
              </p>
              <div className="flex justify-center gap-1.5">
                {revealOrder.map((uid, idx) => {
                  const p = room.players[uid];
                  return (
                    <div
                      key={uid}
                      className={`h-1.5 rounded-full transition-all ${
                        p?.hasConfirmedReveal
                          ? 'w-7 bg-[#10B981]'
                          : idx === activeRevealIndex
                            ? 'w-9 bg-[#3B82F6]'
                            : 'w-3 bg-slate-300 dark:bg-slate-700'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* STRICT: Only the active player sees the flip card & secret role */}
            {isMyRevealTurn ? (
              activeRevealPlayer.hasConfirmedReveal ? (
                <div className="rounded-3xl bg-white dark:bg-[#111827] border border-[#10B981]/40 p-7 sm:p-8 text-center space-y-5 animate-bayang-scale">
                  <div className="w-16 h-16 rounded-2xl bg-[#10B981]/12 text-[#10B981] flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div>
                    <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                      Identitas Terkonfirmasi!
                    </h2>
                    <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                      {isHost
                        ? isLastRevealPlayer
                          ? 'Semua pemain sudah selesai melihat identitasnya. Klik tombol di bawah untuk memulai diskusi!'
                          : `Kamu sudah selesai. Klik tombol di bawah agar ${nextRevealPlayer?.name || 'pemain berikutnya'} bisa melihat identitasnya.`
                        : isLastRevealPlayer
                          ? 'Kamu sudah selesai. Menunggu host memulai fase diskusi...'
                          : 'Kamu sudah selesai. Menunggu host memanggil pemain berikutnya...'}
                    </p>
                  </div>
                  {isHost && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleHostAdvanceRevealTurn()}
                      className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                    >
                      <span>
                        {isLastRevealPlayer
                          ? 'Semua Siap — Mulai Diskusi'
                          : `Lanjut ke ${nextRevealPlayer?.name || 'Pemain Berikutnya'}`}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="perspective-1200">
                    <div
                      className={`relative grid w-full transition-transform duration-500 ease-out transform-style-3d ${
                        revealCardOpen ? 'rotate-y-180' : ''
                      }`}
                    >
                      {/* Front card */}
                      <div className="col-start-1 row-start-1 min-h-[360px] backface-hidden rounded-3xl bg-white dark:bg-[#111827] border-2 border-[#3B82F6]/40 p-7 flex flex-col items-center justify-between text-center shadow-xl">
                        <div
                          className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl"
                          style={{ backgroundColor: profile.avatarColor }}
                        >
                          {profile.displayName.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="py-4">
                          <p className="text-xs font-semibold text-[#3B82F6] dark:text-[#60A5FA]">
                            Giliranmu sekarang!
                          </p>
                          <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                            {profile.displayName}
                          </h2>
                          <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400">
                            Identitas ini <strong>hanya muncul di layarmu</strong>. Pemain lain sedang menunggu giliran mereka.
                          </p>
                        </div>
                        <button
                          type="button"
                          data-silent="true"
                          disabled={!myIdentity}
                          onClick={handleOpenMyRevealCard}
                          className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                        >
                          <Eye className="w-4 h-4" />
                          <span>{myIdentity ? 'Lihat Identitasku' : 'Memuat identitas...'}</span>
                        </button>
                      </div>

                      {/* Back card (Strictly only this player's identity) */}
                      <div
                        className={`col-start-1 row-start-1 min-h-[360px] backface-hidden rotate-y-180 rounded-3xl bg-gradient-to-b ${
                          myIdentity?.role === 'CIVILIAN'
                            ? 'from-[#0F1E3A] to-[#111827] border-[#3B82F6]/60'
                            : myIdentity?.role === 'UNDERCOVER'
                              ? 'from-[#23123A] to-[#111827] border-[#8B5CF6]/60'
                              : 'from-[#1F2430] to-[#0B0F17] border-slate-400/60'
                        } border-2 p-7 flex flex-col items-center justify-between text-center shadow-2xl text-white`}
                      >
                        <p className="text-xs text-slate-300">Hanya terlihat di layarmu</p>
                        <div className="my-auto py-4">
                          <p className="text-xs text-slate-400">Peranmu</p>
                          <p
                            className={`mt-1 font-display text-3xl font-bold tracking-wider ${
                              myIdentity?.role === 'CIVILIAN'
                                ? 'text-[#60A5FA]'
                                : myIdentity?.role === 'UNDERCOVER'
                                  ? 'text-[#C4B5FD]'
                                  : 'text-slate-100'
                            }`}
                          >
                            {myIdentity ? getRoleDisplayName(myIdentity.role) : '...'}
                          </p>
                          <div className="mt-6 pt-5 border-t border-white/10">
                            <p className="text-xs text-slate-400">Kata Rahasia</p>
                            {myIdentity?.role === 'MR_WHITE' ? (
                              <p className="mt-2 font-display text-lg font-semibold text-white">
                                Kamu adalah Mr. White
                                <span className="block mt-1 text-sm font-normal text-slate-300">
                                  Kamu tidak memiliki kata rahasia.
                                </span>
                              </p>
                            ) : (
                              <p className="mt-2 font-display text-3xl font-bold text-white break-words">
                                {myIdentity?.secretWord || '...'}
                              </p>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          data-silent="true"
                          disabled={actionBusy}
                          onClick={() => void handleConfirmMyRevealDone()}
                          className="w-full min-h-[52px] rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Selesai, Saya Sudah Melihat</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {hasFlippedThisTurn && !revealCardOpen && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleConfirmMyRevealDone()}
                      className="w-full min-h-[48px] rounded-xl bg-[#10B981] text-white font-semibold text-sm"
                    >
                      Selesai, Konfirmasi ke Host
                    </button>
                  )}
                </div>
              )
            ) : (
              /* OTHER PLAYERS (including Host when not their turn): Zero secret card shown! */
              <div className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-7 sm:p-8 text-center space-y-5">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl mx-auto"
                  style={{ backgroundColor: activeRevealPlayer.avatarColor }}
                >
                  {activeRevealPlayer.name.slice(0, 1).toUpperCase()}
                </div>

                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    {activeRevealPlayer.hasConfirmedReveal
                      ? 'Pemain telah mengonfirmasi'
                      : 'Sedang melihat identitas rahasia'}
                  </p>
                  <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                    {activeRevealPlayer.name}
                  </h2>
                  <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400">
                    {activeRevealPlayer.hasConfirmedReveal
                      ? isHost
                        ? isLastRevealPlayer
                          ? `${activeRevealPlayer.name} sudah selesai. Semua pemain siap memulai diskusi!`
                          : `${activeRevealPlayer.name} sudah selesai melihat identitasnya. Tekan tombol di bawah untuk memanggil ${nextRevealPlayer?.name}.`
                        : `${activeRevealPlayer.name} sudah selesai. Menunggu host melanjutkan giliran...`
                      : `Kartu identitas hanya tampil di layar ${activeRevealPlayer.name}. Tunggu hingga ia menekan tombol Selesai.`}
                  </p>
                </div>

                {isHost && activeRevealPlayer.hasConfirmedReveal ? (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleHostAdvanceRevealTurn()}
                    className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <span>
                      {isLastRevealPlayer
                        ? 'Semua Siap — Mulai Diskusi'
                        : `Lanjut ke ${nextRevealPlayer?.name || 'Pemain Berikutnya'}`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <div className="space-y-3">
                    <div className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin text-[#3B82F6]" />
                      <span>
                        {activeRevealPlayer.hasConfirmedReveal
                          ? 'Menunggu host menekan Lanjut...'
                          : `Menunggu ${activeRevealPlayer.name} menekan Selesai...`}
                      </span>
                    </div>
                    {isHost && (
                      <div>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleHostAdvanceRevealTurn()}
                          className="min-h-[40px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 disabled:opacity-50"
                        >
                          {isLastRevealPlayer
                            ? 'Lewati & Mulai Diskusi'
                            : `Lewati ke ${nextRevealPlayer?.name || 'Pemain Berikutnya'}`}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Status checklist of all players (public progress only — zero role leaks!) */}
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                Progres Pembagian Identitas
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {revealOrder.map((uid, idx) => {
                  const p = room.players[uid];
                  if (!p) return null;
                  const isActive = idx === activeRevealIndex;
                  return (
                    <div key={uid} className="py-2.5 flex items-center gap-3">
                      <span className="w-5 text-xs font-mono text-slate-400 tabular-nums">
                        {idx + 1}.
                      </span>
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0"
                        style={{ backgroundColor: p.avatarColor }}
                      >
                        {p.name.slice(0, 1).toUpperCase()}
                      </div>
                      <span className="flex-1 text-sm font-medium text-slate-900 dark:text-white truncate">
                        {p.name}
                        {uid === profile.uid && (
                          <span className="ml-1.5 text-xs text-slate-400">(kamu)</span>
                        )}
                      </span>
                      <span
                        className={`text-xs font-medium shrink-0 ${
                          p.hasConfirmedReveal
                            ? 'text-[#10B981]'
                            : isActive
                              ? 'text-[#3B82F6] dark:text-[#60A5FA]'
                              : 'text-slate-400'
                        }`}
                      >
                        {p.hasConfirmedReveal
                          ? 'Selesai'
                          : isActive
                            ? 'Sedang melihat'
                            : 'Menunggu'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ---------------- PHASE 2: DISCUSSION ---------------- */}
        {room.state.phase === 'DISCUSSION' && (
          <div className="space-y-6">
            {room.state.lastMrWhiteWrongGuess && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-sm text-amber-700 dark:text-amber-300 text-center">
                Tebakan Mr. White ({room.state.lastMrWhiteWrongGuess.playerName}: &ldquo;
                {room.state.lastMrWhiteWrongGuess.guessedWord}&rdquo;) salah! Permainan dilanjutkan.
              </div>
            )}

            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center space-y-5">
              <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>Ronde Diskusi {room.state.currentRound}</span>
                <span aria-hidden="true">·</span>
                <span>Kategori {room.state.category}</span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-800 dark:text-white">
                  <Clock className="w-3.5 h-3.5" />
                  {String(Math.floor(timerRemainingSec / 60)).padStart(2, '0')}:
                  {String(timerRemainingSec % 60).padStart(2, '0')}
                </span>
              </div>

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
                    {currentSpeaker.uid === profile.uid && (
                      <span className="ml-2 text-base font-medium text-[#3B82F6]">(giliranmu)</span>
                    )}
                  </h2>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Berikan satu petunjuk singkat tanpa menyebut kata rahasiamu.
                  </p>
                </div>
              )}

              {isHost ? (
                <div className="flex flex-col sm:flex-row justify-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleHostNextSpeaker()}
                    className="min-h-[48px] px-6 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <span>Giliran Berikutnya</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleHostGoToVoting()}
                    className="min-h-[48px] px-6 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                  >
                    <VoteIcon className="w-4 h-4" />
                    <span>Akhiri Diskusi &amp; Voting</span>
                  </button>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Host akan memindahkan giliran &amp; memulai voting.
                </p>
              )}
            </div>

            {/* Real-time WebRTC Voice (Speaker -> Listeners) + Clue Chat + 2x Repeat Request */}
            {currentSpeaker && (
              <DiscussionCommPanel
                roomCode={room.meta.roomCode}
                currentRound={room.state.currentRound}
                activeSpeakerIndex={room.state.activeSpeakerIndex % Math.max(1, myAliveOrder.length)}
                currentSpeaker={currentSpeaker}
                myUid={profile.uid}
                myName={profile.displayName}
                myAvatarColor={profile.avatarColor}
                isMyAlive={Boolean(me?.isAlive)}
                isHost={isHost}
                defaultCommMode={room.state.discussionCommMode || 'VOICE'}
                onHostChangeDefaultCommMode={(mode) => void handleHostChangeDefaultCommMode(mode)}
              />
            )}

            {/* Collapsible personal reminder (hidden by default, ONLY reads my own UID node) */}
            {myIdentity && (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Pengingat pribadi (hanya di HP-mu)
                  </p>
                  {peekReminderOpen ? (
                    <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                      {getRoleDisplayName(myIdentity.role)} ·{' '}
                      {myIdentity.role === 'MR_WHITE' ? 'Tanpa kata' : myIdentity.secretWord}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-sm text-slate-400">••••••••••</p>
                  )}
                </div>
                <button
                  type="button"
                  data-silent="true"
                  onClick={() => {
                    if (peekReminderOpen) playCardHide();
                    else playCardFlip();
                    setPeekReminderOpen((v) => !v);
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0"
                >
                  {peekReminderOpen ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{peekReminderOpen ? 'Tutup' : 'Intip'}</span>
                </button>
              </div>
            )}

            {/* Turn order list */}
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
                Urutan Bicara ({myAliveOrder.length} bertahan)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {myAliveOrder.map((uid, idx) => {
                  const p = room.players[uid];
                  if (!p) return null;
                  const speaking = idx === room.state.activeSpeakerIndex % myAliveOrder.length;
                  return (
                    <div
                      key={uid}
                      className={`p-3 rounded-xl border flex items-center gap-3 ${
                        speaking
                          ? 'bg-[#3B82F6]/10 border-[#3B82F6]/50'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-transparent'
                      }`}
                    >
                      <span className="w-5 text-xs font-mono text-slate-400 tabular-nums">
                        {idx + 1}.
                      </span>
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0"
                        style={{ backgroundColor: p.avatarColor }}
                      >
                        {p.name.slice(0, 1).toUpperCase()}
                      </div>
                      <span className="flex-1 text-sm font-medium text-slate-900 dark:text-white truncate">
                        {p.name}
                      </span>
                      {speaking && (
                        <span className="text-xs font-medium text-[#3B82F6] dark:text-[#60A5FA]">
                          Bicara
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ---------------- PHASE 3: SECRET VOTING ---------------- */}
        {room.state.phase === 'VOTING' && (
          <div className="max-w-2xl mx-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {room.state.revoteCandidateIds ? 'Voting Ulang (Seri)' : 'Pemungutan Suara Rahasia'}
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {voteCount}/{alivePlayers.length} memilih
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#8B5CF6] transition-all duration-300"
                style={{ width: `${(voteCount / Math.max(1, alivePlayers.length)) * 100}%` }}
              />
            </div>

            {!me?.isAlive ? (
              <p className="text-sm text-slate-500 py-4 text-center">
                Kamu telah tereliminasi dan tidak dapat memilih.
              </p>
            ) : me.hasVoted ? (
              <div className="py-6 text-center space-y-2">
                <CheckCircle2 className="w-10 h-10 text-[#10B981] mx-auto" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Suaramu sudah terkunci secara rahasia!
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {allAliveVoted
                    ? isHost
                      ? 'Semua pemain sudah memilih. Klik tombol Hitung Hasil di bawah!'
                      : 'Semua pemain sudah memilih. Menunggu host membuka hasil...'
                    : 'Menunggu pemain lain selesai memilih...'}
                </p>
              </div>
            ) : (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pilih satu pemain yang paling mencurigakan. Pilihanmu rahasia sampai voting ditutup.
                </p>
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
                          className={`min-h-[56px] px-3.5 rounded-xl border flex items-center gap-3 text-left transition-colors ${
                            selectedVoteUid === cand.uid
                              ? 'bg-[#8B5CF6]/15 border-[#8B5CF6]'
                              : disabled
                                ? 'opacity-40 cursor-not-allowed bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800'
                                : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 hover:border-slate-400'
                          }`}
                        >
                          <div
                            className="w-9 h-9 rounded-lg flex items-center justify-center text-white text-sm font-bold shrink-0"
                            style={{ backgroundColor: cand.avatarColor }}
                          >
                            {cand.name.slice(0, 1).toUpperCase()}
                          </div>
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {cand.name}
                            {isSelf && <span className="ml-1 text-xs font-normal text-slate-400">(kamu)</span>}
                          </span>
                        </button>
                      );
                    })}
                </div>
                <button
                  type="button"
                  disabled={!selectedVoteUid || actionBusy}
                  onClick={() => void handleCastMyVote()}
                  className="w-full min-h-[52px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 text-white font-semibold text-sm"
                >
                  Kirim Suara Rahasia
                </button>
              </>
            )}

            {/* Status who already voted (never shows target!) */}
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
              {alivePlayers.map((p) => (
                <span
                  key={p.uid}
                  className={p.hasVoted ? 'text-[#10B981] font-medium' : 'text-slate-400'}
                >
                  {p.name}: {p.hasVoted ? 'Sudah memilih' : 'Belum'}
                </span>
              ))}
            </div>

            {isHost && (
              <button
                type="button"
                disabled={voteCount === 0 || actionBusy}
                onClick={() => void handleHostFinalizeVotes()}
                className={`w-full min-h-[50px] rounded-xl text-white font-semibold text-sm transition-colors disabled:opacity-45 ${
                  allAliveVoted
                    ? 'bg-[#3B82F6] hover:bg-[#2563EB]'
                    : 'bg-slate-700 hover:bg-slate-600'
                }`}
              >
                Tutup Voting &amp; Hitung Hasil ({voteCount}/{alivePlayers.length})
              </button>
            )}
          </div>
        )}

        {/* ---------------- PHASE 4: VOTE RESULT ---------------- */}
        {room.state.phase === 'VOTE_RESULT' && room.state.lastVoteResult && (
          <div className="max-w-2xl mx-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Total suara: {room.state.lastVoteResult.totalVotes}
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-white">
                {room.state.lastVoteResult.resolution === 'REVOTE'
                  ? 'Suara Seri! Voting Ulang'
                  : room.state.lastVoteResult.resolution === 'NO_ELIMINATION'
                    ? 'Tidak Ada yang Dieliminasi'
                    : room.state.lastVoteResult.resolution === 'RANDOM'
                      ? `Seri Diputus Acak: ${room.players[room.state.lastVoteResult.eliminatedPlayerId || '']?.name}`
                      : `Suara Terbanyak: ${room.players[room.state.lastVoteResult.eliminatedPlayerId || '']?.name}`}
              </h2>
            </div>

            <div className="space-y-4">
              {Object.entries(room.state.lastVoteResult.counts)
                .sort((a, b) => b[1] - a[1])
                .map(([uid, count]) => {
                  const p = room.players[uid];
                  const pct =
                    room.state.lastVoteResult!.totalVotes > 0
                      ? Math.round((count / room.state.lastVoteResult!.totalVotes) * 100)
                      : 0;
                  const isElim = uid === room.state.lastVoteResult!.eliminatedPlayerId;
                  return (
                    <div key={uid} className="space-y-1.5">
                      <div className="flex items-center justify-between text-sm">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {p?.name || 'Pemain'}
                          {isElim && (
                            <span className="ml-1.5 text-xs font-medium text-rose-500">
                              · Tereliminasi
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          {count} suara ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${isElim ? 'bg-rose-500' : 'bg-[#3B82F6]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>

            {isHost ? (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleHostProceedFromResult()}
                className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm"
              >
                {room.state.lastVoteResult.resolution === 'REVOTE'
                  ? 'Mulai Voting Ulang'
                  : room.state.lastVoteResult.eliminatedPlayerId
                    ? 'Lihat Eliminasi'
                    : 'Lanjut Diskusi Berikutnya'}
              </button>
            ) : (
              <p className="text-center text-xs text-slate-400">
                Menunggu host melanjutkan permainan...
              </p>
            )}
          </div>
        )}

        {/* ---------------- PHASE 5: ELIMINATION ---------------- */}
        {room.state.phase === 'ELIMINATION' && (
          <div className="max-w-lg mx-auto rounded-3xl bg-white dark:bg-[#111827] border border-rose-500/40 p-8 text-center space-y-5 animate-bayang-scale">
            {(() => {
              const elim = room.players[room.state.pendingEliminatedUid || ''];
              return (
                <>
                  <div className="w-20 h-20 rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center mx-auto">
                    <UserX className="w-10 h-10" />
                  </div>
                  <div>
                    <p className="text-xs font-medium text-rose-500">Pemain tereliminasi</p>
                    <h2 className="mt-1 font-display text-3xl font-bold text-slate-900 dark:text-white">
                      {elim?.name || 'Pemain'}
                    </h2>
                  </div>

                  {elim?.revealedRole ? (
                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                      <p className="text-xs text-slate-500 dark:text-slate-400">Identitasnya</p>
                      <p className="mt-1 font-display text-2xl font-bold text-[#3B82F6] dark:text-[#60A5FA]">
                        {getRoleDisplayName(elim.revealedRole)}
                      </p>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Perannya dirahasiakan hingga permainan selesai.
                    </p>
                  )}

                  {elim?.revealedRole === 'MR_WHITE' && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-sm text-amber-700 dark:text-amber-300 flex items-start gap-2 text-left">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>Mr. White ditemukan! Mendapat 1 kesempatan terakhir menebak kata Warga.</span>
                    </div>
                  )}

                  {isHost ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void handleHostProceedFromElimination()}
                      className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm"
                    >
                      Lanjutkan
                    </button>
                  ) : (
                    <p className="text-xs text-slate-400">Menunggu host melanjutkan...</p>
                  )}
                </>
              );
            })()}
          </div>
        )}

        {/* ---------------- PHASE 6: MR. WHITE FINAL GUESS ---------------- */}
        {room.state.phase === 'MR_WHITE_GUESS' && (
          <div className="max-w-lg mx-auto rounded-3xl bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 p-7 sm:p-8 text-center space-y-5">
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Kesempatan Terakhir Mr. White
            </h2>
            {room.state.pendingEliminatedUid === profile.uid ? (
              <>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Kamu ditemukan! Tebak kata rahasia Warga sekarang untuk menang sendiri.
                </p>
                <input
                  type="text"
                  value={mrWhiteGuessInput}
                  onChange={(e) => setMrWhiteGuessInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSubmitMyMrWhiteGuess();
                  }}
                  placeholder="Ketik kata Warga..."
                  autoFocus
                  className="w-full min-h-[52px] px-4 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-600 text-center text-base font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#8B5CF6]"
                />
                <button
                  type="button"
                  disabled={mrWhiteSubmitting || !mrWhiteGuessInput.trim()}
                  onClick={() => void handleSubmitMyMrWhiteGuess()}
                  className="w-full min-h-[52px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 text-white font-semibold text-sm"
                >
                  {mrWhiteSubmitting ? 'Mengirim...' : 'Kirim Tebakan'}
                </button>
              </>
            ) : (
              <div className="space-y-3 py-4">
                <Loader2 className="w-8 h-8 animate-spin text-[#8B5CF6] mx-auto" />
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Menunggu{' '}
                  <strong>
                    {room.players[room.state.pendingEliminatedUid || '']?.name || 'Mr. White'}
                  </strong>{' '}
                  menebak kata rahasia Warga...
                </p>
              </div>
            )}
          </div>
        )}

        {/* ---------------- PHASE 7: GAME OVER ---------------- */}
        {room.state.phase === 'GAME_OVER' && room.state.winner && (
          <div className="max-w-3xl mx-auto rounded-3xl bg-gradient-to-b from-[#111D35] to-[#0E1420] border border-[#3B82F6]/40 p-7 sm:p-9 text-center text-white space-y-6">
            <Trophy className="w-14 h-14 text-[#60A5FA] mx-auto" />
            <div>
              <h2 className="font-display text-3xl sm:text-4xl font-bold">
                {room.state.winner.label}
              </h2>
              <p className="mt-2 text-sm sm:text-base text-slate-300">
                {room.state.winner.description}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-5 border-t border-white/10">
              <div>
                <p className="text-xs text-slate-400">Kata Warga</p>
                <p className="mt-1 font-display font-bold text-xl text-[#93C5FD]">
                  {room.state.revealedCivilianWord}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Kata Undercover</p>
                <p className="mt-1 font-display font-bold text-xl text-[#C4B5FD]">
                  {room.state.revealedUndercoverWord}
                </p>
              </div>
            </div>

            <div className="pt-5 border-t border-white/10 text-left divide-y divide-white/10">
              {playersList.map((p) => {
                const role = room.state.revealedRoles?.[p.uid];
                const isWinner = room.state.winner!.winnerIds.includes(p.uid);
                return (
                  <div key={p.uid} className="py-3 flex items-center justify-between gap-3 text-sm">
                    <span className="font-medium truncate">
                      {p.name}
                      {isWinner && (
                        <span className="ml-2 text-xs text-[#34D399]">· Menang</span>
                      )}
                    </span>
                    <span className="text-xs text-slate-300 shrink-0">
                      {role ? getRoleDisplayName(role) : '-'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {isHost && (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleHostPlayAgainInRoom()}
                  className="min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Main Lagi di Ruang Ini</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleLeave()}
                className={`min-h-[52px] rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-sm ${
                  !isHost ? 'sm:col-span-2' : ''
                }`}
              >
                Kembali ke Menu Utama
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
