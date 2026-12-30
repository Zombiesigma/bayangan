import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Home,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Trophy,
  UserX,
  Volume2,
  VolumeX,
  Vote as VoteIcon,
} from 'lucide-react';
import {
  calculateVoteResult,
  evaluateWinCondition,
  getModeDisplayName,
  getRoleDisplayName,
  isMrWhiteGuessCorrect,
} from '../engine/gameEngine';
import type { GamePlayer, GameSession, Vote } from '../types/game';
import {
  playCardFlip,
  playCardHide,
  playClick,
  playElimination,
  playError,
  playRoleReveal,
  playTick,
  playVictory,
  playVote,
} from '../utils/audio';

interface PassAndPlayFlowProps {
  session: GameSession;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onUpdateSession: (next: GameSession) => void;
  onCompleteGame: (finished: GameSession) => void;
  onPlayAgain: () => void;
  onExitToMenu: () => void;
}

export function PassAndPlayFlow({
  session,
  soundEnabled,
  onToggleSound,
  onUpdateSession,
  onCompleteGame,
  onPlayAgain,
  onExitToMenu,
}: PassAndPlayFlowProps) {
  // Local UI state for reveal auto-hide countdown & discussion timer
  const [revealSecondsLeft, setRevealSecondsLeft] = useState(session.settings.revealDurationSec);
  const [discussionSecondsLeft, setDiscussionSecondsLeft] = useState(session.settings.discussionTimerSec);
  const [discussionRunning, setDiscussionRunning] = useState(false);

  // Local private voting handover state (never reveals previous player's vote)
  const [voteCardUnlocked, setVoteCardUnlocked] = useState(false);
  const [voteHandover, setVoteHandover] = useState(false);
  const [selectedVoteTarget, setSelectedVoteTarget] = useState<string | null>(null);

  // Mr. White guess input
  const [mrWhiteGuessInput, setMrWhiteGuessInput] = useState('');
  const [mrWhiteGuessFeedback, setMrWhiteGuessFeedback] = useState<string | null>(null);

  // Exit confirm modal (never window.confirm)
  const [showExitConfirm, setShowExitConfirm] = useState(false);

  const alivePlayers = useMemo(
    () => session.players.filter((p) => p.isAlive),
    [session.players],
  );

  const orderedAliveSpeakers = useMemo(() => {
    return session.turnOrder
      .map((id) => session.players.find((p) => p.id === id))
      .filter((p): p is GamePlayer => Boolean(p && p.isAlive));
  }, [session.turnOrder, session.players]);

  const currentRevealPlayer = session.players[session.activeRevealIndex];
  const currentSpeaker =
    orderedAliveSpeakers[session.activeSpeakerIndex % Math.max(1, orderedAliveSpeakers.length)];

  const votersList = alivePlayers;
  const currentVoter = votersList[session.activeVoterIndex];

  const voteCandidates = useMemo(() => {
    if (session.revoteCandidateIds && session.revoteCandidateIds.length > 0) {
      return alivePlayers.filter((p) => session.revoteCandidateIds!.includes(p.id));
    }
    return alivePlayers;
  }, [alivePlayers, session.revoteCandidateIds]);

  // Reset reveal countdown whenever card opens
  useEffect(() => {
    if (session.currentPhase === 'ROLE_REVEAL' && session.revealCardOpen) {
      setRevealSecondsLeft(session.settings.revealDurationSec);
    }
  }, [session.currentPhase, session.revealCardOpen, session.activeRevealIndex, session.settings.revealDurationSec]);

  // Countdown for reveal auto-hide
  useEffect(() => {
    if (session.currentPhase !== 'ROLE_REVEAL' || !session.revealCardOpen) return;
    if (session.settings.revealDurationSec <= 0) return;

    const timer = window.setInterval(() => {
      setRevealSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.currentPhase, session.revealCardOpen, session.activeRevealIndex, session.settings.revealDurationSec]);

  // Auto-hide when reveal timer reaches 0
  useEffect(() => {
    if (
      session.currentPhase === 'ROLE_REVEAL' &&
      session.revealCardOpen &&
      session.settings.revealDurationSec > 0 &&
      revealSecondsLeft === 0
    ) {
      handleHideIdentity();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealSecondsLeft]);

  // Discussion timer
  useEffect(() => {
    if (session.currentPhase !== 'DISCUSSION' || !discussionRunning) return;
    const timer = window.setInterval(() => {
      setDiscussionSecondsLeft((prev) => {
        if (prev <= 1) {
          setDiscussionRunning(false);
          playError();
          return 0;
        }
        if (prev <= 6) playTick();
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.currentPhase, discussionRunning]);

  // Reset discussion timer on speaker change
  useEffect(() => {
    if (session.currentPhase === 'DISCUSSION') {
      setDiscussionSecondsLeft(session.settings.discussionTimerSec);
      setDiscussionRunning(false);
    }
  }, [session.currentPhase, session.activeSpeakerIndex, session.currentRound, session.settings.discussionTimerSec]);

  /* ---------------- PHASE 1: ROLE REVEAL ---------------- */

  const handleStartDistribution = () => {
    playClick();
    onUpdateSession({
      ...session,
      currentPhase: 'ROLE_REVEAL',
      activeRevealIndex: 0,
      revealCardOpen: false,
      revealHandover: false,
    });
  };

  const handleRevealIdentity = () => {
    if (!currentRevealPlayer || currentRevealPlayer.hasRevealed) return;
    playCardFlip();
    window.setTimeout(() => playRoleReveal(currentRevealPlayer.role), 120);
    onUpdateSession({
      ...session,
      revealCardOpen: true,
      revealHandover: false,
    });
  };

  const handleHideIdentity = () => {
    if (!currentRevealPlayer) return;
    playCardHide();
    const updatedPlayers = session.players.map((p, idx) =>
      idx === session.activeRevealIndex ? { ...p, hasRevealed: true } : p,
    );
    const isLast = session.activeRevealIndex >= session.players.length - 1;
    onUpdateSession({
      ...session,
      players: updatedPlayers,
      revealCardOpen: false,
      revealHandover: true,
      // Keep activeRevealIndex pointing at finished index until next player confirms
      activeRevealIndex: isLast ? session.activeRevealIndex : session.activeRevealIndex,
    });
  };

  const handleNextRevealPlayer = () => {
    playClick();
    const isLast = session.activeRevealIndex >= session.players.length - 1;
    if (isLast) {
      onUpdateSession({
        ...session,
        currentPhase: 'DISCUSSION',
        activeSpeakerIndex: 0,
        revealCardOpen: false,
        revealHandover: false,
      });
    } else {
      onUpdateSession({
        ...session,
        activeRevealIndex: session.activeRevealIndex + 1,
        revealCardOpen: false,
        revealHandover: false,
      });
    }
  };

  /* ---------------- PHASE 2: DISCUSSION ---------------- */

  const handleNextSpeaker = () => {
    playClick();
    const nextIdx = session.activeSpeakerIndex + 1;
    if (nextIdx >= orderedAliveSpeakers.length) {
      // Completed one full turn around the circle
      if (session.currentRound < session.totalDiscussionRounds) {
        onUpdateSession({
          ...session,
          currentRound: session.currentRound + 1,
          activeSpeakerIndex: 0,
        });
      } else {
        handleBeginVoting();
      }
    } else {
      onUpdateSession({
        ...session,
        activeSpeakerIndex: nextIdx,
      });
    }
  };

  const handleBeginVoting = () => {
    playClick();
    setDiscussionRunning(false);
    setVoteCardUnlocked(false);
    setVoteHandover(false);
    setSelectedVoteTarget(null);
    onUpdateSession({
      ...session,
      currentPhase: 'VOTING',
      activeVoterIndex: 0,
      currentRoundVotes: [],
      players: session.players.map((p) => ({ ...p, hasVoted: false })),
    });
  };

  /* ---------------- PHASE 3: PRIVATE VOTING ---------------- */

  const handleSubmitPrivateVote = () => {
    if (!currentVoter || !selectedVoteTarget) return;
    playVote();

    const vote: Vote = {
      voterId: currentVoter.id,
      targetId: selectedVoteTarget,
      round: session.currentRound,
      timestamp: Date.now(),
    };

    const nextVotes = [
      ...session.currentRoundVotes.filter((v) => v.voterId !== currentVoter.id),
      vote,
    ];
    const updatedPlayers = session.players.map((p) =>
      p.id === currentVoter.id ? { ...p, hasVoted: true } : p,
    );

    const isLastVoter = session.activeVoterIndex >= votersList.length - 1;
    if (isLastVoter) {
      const result = calculateVoteResult({
        votes: nextVotes,
        round: session.currentRound,
        tieRule: session.settings.tieRule,
        isRevote: Boolean(session.revoteCandidateIds),
      });
      setVoteCardUnlocked(false);
      setVoteHandover(false);
      setSelectedVoteTarget(null);
      onUpdateSession({
        ...session,
        players: updatedPlayers,
        currentRoundVotes: nextVotes,
        lastVoteResult: result,
        votingHistory: [...session.votingHistory, result],
        pendingEliminatedId: result.eliminatedPlayerId,
        currentPhase: 'VOTE_RESULT',
      });
    } else {
      setVoteCardUnlocked(false);
      setVoteHandover(true);
      setSelectedVoteTarget(null);
      onUpdateSession({
        ...session,
        players: updatedPlayers,
        currentRoundVotes: nextVotes,
      });
    }
  };

  const handleNextVoterReady = () => {
    playClick();
    setVoteHandover(false);
    setVoteCardUnlocked(false);
    setSelectedVoteTarget(null);
    onUpdateSession({
      ...session,
      activeVoterIndex: session.activeVoterIndex + 1,
    });
  };

  /* ---------------- PHASE 4 & 5: VOTE RESULT & ELIMINATION ---------------- */

  const finishWithWinner = (nextSession: GameSession) => {
    playVictory();
    const finished: GameSession = {
      ...nextSession,
      currentPhase: 'GAME_OVER',
      endedAt: Date.now(),
    };
    onUpdateSession(finished);
    onCompleteGame(finished);
  };

  const handleProceedFromVoteResult = () => {
    const res = session.lastVoteResult;
    if (!res) return;

    if (res.resolution === 'REVOTE' && res.tiedPlayerIds.length > 1) {
      playClick();
      setVoteCardUnlocked(false);
      setVoteHandover(false);
      setSelectedVoteTarget(null);
      onUpdateSession({
        ...session,
        currentPhase: 'VOTING',
        revoteCandidateIds: res.tiedPlayerIds,
        activeVoterIndex: 0,
        currentRoundVotes: [],
        players: session.players.map((p) => ({ ...p, hasVoted: false })),
      });
      return;
    }

    if (!res.eliminatedPlayerId) {
      // No elimination — proceed to next discussion round
      playClick();
      onUpdateSession({
        ...session,
        currentPhase: 'DISCUSSION',
        currentRound: session.currentRound + 1,
        activeSpeakerIndex: 0,
        revoteCandidateIds: null,
        pendingEliminatedId: null,
      });
      return;
    }

    // Eliminate player
    playElimination();
    const updatedPlayers = session.players.map((p) =>
      p.id === res.eliminatedPlayerId
        ? { ...p, isAlive: false, eliminatedRound: session.currentRound, eliminatedBy: 'VOTE' as const }
        : p,
    );
    onUpdateSession({
      ...session,
      players: updatedPlayers,
      revoteCandidateIds: null,
      pendingEliminatedId: res.eliminatedPlayerId,
      currentPhase: 'ELIMINATION',
    });
  };

  const handleProceedFromElimination = () => {
    const eliminated = session.players.find((p) => p.id === session.pendingEliminatedId);
    if (!eliminated) {
      onUpdateSession({
        ...session,
        currentPhase: 'DISCUSSION',
        currentRound: session.currentRound + 1,
        activeSpeakerIndex: 0,
        pendingEliminatedId: null,
      });
      return;
    }

    // Mr. White gets a final guess when eliminated via vote!
    if (eliminated.role === 'MR_WHITE') {
      playClick();
      setMrWhiteGuessInput('');
      setMrWhiteGuessFeedback(null);
      onUpdateSession({
        ...session,
        currentPhase: 'MR_WHITE_GUESS',
      });
      return;
    }

    const winner = evaluateWinCondition(session.players, session.gameMode);
    if (winner) {
      finishWithWinner({ ...session, winner });
    } else {
      playClick();
      onUpdateSession({
        ...session,
        currentPhase: 'DISCUSSION',
        currentRound: session.currentRound + 1,
        activeSpeakerIndex: 0,
        pendingEliminatedId: null,
      });
    }
  };

  /* ---------------- PHASE 6: MR. WHITE FINAL GUESS ---------------- */

  const handleSubmitMrWhiteGuess = () => {
    const eliminated = session.players.find((p) => p.id === session.pendingEliminatedId);
    if (!eliminated) return;
    const guess = mrWhiteGuessInput.trim();
    if (!guess) {
      setMrWhiteGuessFeedback('Masukkan tebakan kata rahasia Warga.');
      playError();
      return;
    }

    const correct = isMrWhiteGuessCorrect(guess, session.civilianWord);
    if (correct) {
      const winner = evaluateWinCondition(session.players, session.gameMode, {
        playerId: eliminated.id,
        playerName: eliminated.name,
        guessedWord: guess,
      });
      finishWithWinner({ ...session, winner });
    } else {
      playElimination();
      const winner = evaluateWinCondition(session.players, session.gameMode);
      if (winner) {
        finishWithWinner({
          ...session,
          winner: {
            ...winner,
            mrWhiteGuess: {
              playerId: eliminated.id,
              playerName: eliminated.name,
              guessedWord: guess,
              correct: false,
            },
          },
        });
      } else {
        setMrWhiteGuessFeedback(
          `Tebakan "${guess}" kurang tepat! Permainan berlanjut ke ronde berikutnya.`,
        );
        window.setTimeout(() => {
          onUpdateSession({
            ...session,
            currentPhase: 'DISCUSSION',
            currentRound: session.currentRound + 1,
            activeSpeakerIndex: 0,
            pendingEliminatedId: null,
          });
        }, 1600);
      }
    }
  };

  const renderTopBar = (subtitle: string) => (
    <header className="sticky top-0 z-20 bg-[#F4F6FA]/95 dark:bg-[#0B0F17]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 pt-safe">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display font-semibold text-sm text-slate-900 dark:text-white truncate">
            {subtitle}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
            {getModeDisplayName(session.gameMode)} · {alivePlayers.length}/{session.players.length} bertahan · Ronde {session.currentRound}
          </p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-silent="true"
            onClick={onToggleSound}
            aria-label={soundEnabled ? 'Matikan efek suara' : 'Aktifkan efek suara'}
            className={`min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center transition-colors ${
              soundEnabled
                ? 'text-[#3B82F6] dark:text-[#60A5FA] hover:bg-[#3B82F6]/10'
                : 'text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              playClick();
              setShowExitConfirm(true);
            }}
            className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center gap-1.5 shrink-0 whitespace-nowrap"
          >
            <Home className="w-4 h-4" />
            <span className="hidden sm:inline">Menu</span>
          </button>
        </div>
      </div>
    </header>
  );

  const exitModal = showExitConfirm && (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 shadow-2xl animate-bayang-scale">
        <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
          Kembali ke menu utama?
        </h3>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
          Progres permainan ini disimpan otomatis di akunmu sehingga bisa dilanjutkan kapan saja.
        </p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              playClick();
              setShowExitConfirm(false);
            }}
            className="min-h-[46px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm font-semibold"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              playClick();
              setShowExitConfirm(false);
              onExitToMenu();
            }}
            className="min-h-[46px] rounded-xl bg-[#3B82F6] text-white text-sm font-semibold"
          >
            Ke Menu
          </button>
        </div>
      </div>
    </div>
  );

  /* ---------------- RENDER: PHASE 1 PREPARE ---------------- */
  if (session.currentPhase === 'ROLE_DISTRIBUTION') {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {renderTopBar('Pembagian Identitas')}
        <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col justify-between gap-6">
          <div className="animate-bayang-enter">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white text-center text-balance">
              Semua pemain sudah siap?
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 text-center">
              Oper ponsel satu per satu sesuai urutan di bawah. Jangan sampai pemain lain melihat layar!
            </p>

            <div className="mt-6 rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">
                <span>Urutan pembagian kartu</span>
                <span className="font-mono tabular-nums">{session.players.length} pemain</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {session.players.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17]"
                  >
                    <span className="w-6 text-xs font-mono text-slate-400 tabular-nums">
                      {idx + 1}.
                    </span>
                    <div
                      className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold shrink-0"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {p.name.slice(0, 1).toUpperCase()}
                    </div>
                    <span className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {p.name}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="pb-safe">
            <button
              type="button"
              onClick={handleStartDistribution}
              className="w-full min-h-[54px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <span>Mulai Bagi Identitas</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </main>
        {exitModal}
      </div>
    );
  }

  /* ---------------- RENDER: PHASE 1 PRIVATE REVEAL ---------------- */
  if (session.currentPhase === 'ROLE_REVEAL' && currentRevealPlayer) {
    const isAllDone =
      session.revealHandover && session.activeRevealIndex >= session.players.length - 1;
    const roleAccent =
      currentRevealPlayer.role === 'CIVILIAN'
        ? {
            bg: 'from-[#0F1E3A] to-[#111827]',
            border: 'border-[#3B82F6]/60',
            text: 'text-[#60A5FA]',
            label: 'WARGA',
            desc: 'Pertahankan kata rahasiamu dan temukan para penyamar.',
          }
        : currentRevealPlayer.role === 'UNDERCOVER'
          ? {
              bg: 'from-[#23123A] to-[#111827]',
              border: 'border-[#8B5CF6]/60',
              text: 'text-[#C4B5FD]',
              label: 'UNDERCOVER',
              desc: 'Berpura-puralah memiliki kata yang sama dengan Warga.',
            }
          : {
              bg: 'from-[#1F2430] to-[#0B0F17]',
              border: 'border-slate-400/60',
              text: 'text-slate-200',
              label: 'MR. WHITE',
              desc: 'Dengarkan petunjuk pemain lain dan tebak kata rahasia mereka!',
            };

    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {renderTopBar('Kartu Identitas Rahasia')}
        <main className="flex-1 max-w-lg w-full mx-auto px-4 sm:px-6 py-8 flex flex-col justify-between gap-6">
          <div className="text-center">
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              Pemain {session.activeRevealIndex + 1} dari {session.players.length}
            </p>
            <div className="mt-3 flex justify-center gap-1">
              {session.players.map((p, idx) => (
                <div
                  key={p.id}
                  className={`h-1.5 rounded-full transition-all ${
                    p.hasRevealed
                      ? 'w-5 bg-[#10B981]'
                      : idx === session.activeRevealIndex
                        ? 'w-7 bg-[#3B82F6]'
                        : 'w-2 bg-slate-300 dark:bg-slate-700'
                  }`}
                />
              ))}
            </div>
          </div>

          {session.revealHandover ? (
            <div className="my-auto rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 text-center animate-bayang-scale">
              <div className="w-16 h-16 rounded-2xl bg-[#10B981]/12 text-[#10B981] flex items-center justify-center mx-auto mb-5">
                {isAllDone ? (
                  <CheckCircle2 className="w-8 h-8" />
                ) : (
                  <EyeOff className="w-8 h-8" />
                )}
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                {isAllDone
                  ? 'Semua identitas sudah dibagikan!'
                  : 'Berikan HP kepada pemain berikutnya'}
              </h2>
              <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-400">
                {isAllDone
                  ? 'Identitas sebelumnya sudah terkunci. Saatnya memulai diskusi!'
                  : `Selanjutnya: ${session.players[session.activeRevealIndex + 1]?.name}. Identitas sebelumnya telah disembunyikan.`}
              </p>
              <button
                type="button"
                onClick={handleNextRevealPlayer}
                className="mt-7 w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm flex items-center justify-center gap-2"
              >
                <span>{isAllDone ? 'Mulai Diskusi' : 'Siap, Giliran Berikutnya'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="my-auto perspective-1200 py-2">
              <div
                className={`relative grid w-full transition-transform duration-500 ease-out transform-style-3d ${
                  session.revealCardOpen ? 'rotate-y-180' : ''
                }`}
              >
                {/* Front side: Private prompt */}
                <div className="col-start-1 row-start-1 min-h-[380px] sm:min-h-[420px] backface-hidden rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-700 p-6 sm:p-8 flex flex-col items-center justify-between text-center shadow-xl shadow-black/15">
                  <div
                    className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl shrink-0"
                    style={{ backgroundColor: currentRevealPlayer.avatarColor }}
                  >
                    {currentRevealPlayer.name.slice(0, 1).toUpperCase()}
                  </div>

                  <div className="py-4">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Giliran rahasia
                    </p>
                    <h2 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white break-words">
                      {currentRevealPlayer.name}
                    </h2>
                    <p className="mt-3 text-sm text-slate-600 dark:text-slate-400 max-w-xs mx-auto">
                      Pastikan tidak ada pemain lain yang melihat layar sebelum membuka kartu.
                    </p>
                  </div>

                  <button
                    type="button"
                    data-silent="true"
                    onClick={handleRevealIdentity}
                    className="w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Lihat Identitasku</span>
                  </button>
                </div>

                {/* Back side: Revealed secret card */}
                <div
                  className={`col-start-1 row-start-1 min-h-[380px] sm:min-h-[420px] backface-hidden rotate-y-180 rounded-3xl bg-gradient-to-b ${roleAccent.bg} border-2 ${roleAccent.border} p-6 sm:p-8 flex flex-col items-center justify-between text-center shadow-2xl`}
                >
                  <div className="w-full flex items-center justify-between text-xs text-slate-300">
                    <span className="truncate pr-2">{currentRevealPlayer.name}</span>
                    {session.settings.revealDurationSec > 0 && session.revealCardOpen && (
                      <span className="font-mono tabular-nums shrink-0">
                        {revealSecondsLeft} dtk
                      </span>
                    )}
                  </div>

                  <div className="my-auto py-4">
                    <p className="text-xs text-slate-400">Peranmu</p>
                    <p className={`mt-1 font-display text-2xl sm:text-3xl font-bold tracking-wider ${roleAccent.text}`}>
                      {roleAccent.label}
                    </p>

                    <div className="mt-6 pt-5 border-t border-white/10">
                      <p className="text-xs text-slate-400">Kata Rahasia</p>
                      {currentRevealPlayer.role === 'MR_WHITE' ? (
                        <p className="mt-2 font-display text-lg font-semibold text-white">
                          Kamu adalah Mr. White
                          <span className="block mt-1 text-sm font-normal text-slate-300">
                            Kamu tidak memiliki kata rahasia.
                          </span>
                        </p>
                      ) : (
                        <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-white tracking-wide break-words">
                          {currentRevealPlayer.secretWord}
                        </p>
                      )}
                    </div>

                    <p className="mt-5 text-xs text-slate-400 max-w-xs mx-auto leading-relaxed">
                      {roleAccent.desc}
                    </p>
                  </div>

                  <button
                    type="button"
                    data-silent="true"
                    onClick={handleHideIdentity}
                    className="w-full min-h-[52px] rounded-xl bg-white/12 hover:bg-white/20 active:scale-[0.99] border border-white/20 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-all"
                  >
                    <EyeOff className="w-4 h-4" />
                    <span>Sudah, Sembunyikan</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <p className="text-center text-xs text-slate-500 dark:text-slate-500 pb-safe">
            Identitas yang sudah disembunyikan tidak dapat dibuka kembali.
          </p>
        </main>
        {exitModal}
      </div>
    );
  }

  /* ---------------- RENDER: PHASE 2 DISCUSSION ---------------- */
  if (session.currentPhase === 'DISCUSSION') {
    const mins = Math.floor(discussionSecondsLeft / 60);
    const secs = discussionSecondsLeft % 60;
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {renderTopBar(`Diskusi Ronde ${session.currentRound}`)}
        <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 pb-28 space-y-6">
          {/* Active speaker spotlight */}
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-6 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Giliran memberi petunjuk · Jangan sebutkan kata rahasia secara langsung
            </p>
            {currentSpeaker && (
              <div className="mt-5 flex flex-col items-center">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl"
                  style={{ backgroundColor: currentSpeaker.avatarColor }}
                >
                  {currentSpeaker.name.slice(0, 1).toUpperCase()}
                </div>
                <h1 className="mt-3 font-display text-3xl font-bold text-slate-900 dark:text-white">
                  {currentSpeaker.name}
                </h1>
              </div>
            )}

            {/* Discussion timer */}
            <div className="mt-6 flex items-center justify-center gap-3">
              <div
                className={`inline-flex items-center gap-2 font-mono text-2xl font-bold tabular-nums ${
                  discussionSecondsLeft <= 10
                    ? 'text-rose-500'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                <Clock className="w-5 h-5 text-slate-400" />
                <span>
                  {String(mins).padStart(2, '0')}:{String(secs).padStart(2, '0')}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setDiscussionRunning((r) => !r);
                }}
                aria-label={discussionRunning ? 'Jeda timer' : 'Mulai timer'}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-800 dark:text-white"
              >
                {discussionRunning ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  setDiscussionRunning(false);
                  setDiscussionSecondsLeft(session.settings.discussionTimerSec);
                }}
                aria-label="Reset timer"
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-800 dark:text-white"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row justify-center gap-3">
              <button
                type="button"
                onClick={handleNextSpeaker}
                className="min-h-[48px] px-6 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <span>
                  {session.activeSpeakerIndex >= orderedAliveSpeakers.length - 1
                    ? session.currentRound < session.totalDiscussionRounds
                      ? 'Lanjut Ronde Berikutnya'
                      : 'Masuk ke Voting'
                    : 'Pemain Berikutnya'}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {session.settings.allowSkipClue && (
                <button
                  type="button"
                  onClick={handleNextSpeaker}
                  className="min-h-[48px] px-5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-medium text-sm flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <SkipForward className="w-4 h-4" />
                  <span>Lewati</span>
                </button>
              )}
            </div>
          </div>

          {/* Turn order & alive players */}
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Urutan Bicara
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {orderedAliveSpeakers.length} masih bermain
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {orderedAliveSpeakers.map((p, idx) => {
                const isCurrent = idx === session.activeSpeakerIndex % orderedAliveSpeakers.length;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center gap-3 p-3 rounded-xl border ${
                      isCurrent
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
                    {isCurrent && (
                      <span className="text-xs font-medium text-[#3B82F6] dark:text-[#60A5FA] shrink-0">
                        Bicara
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {session.players.some((p) => !p.isAlive) && (
              <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                  Sudah tereliminasi
                </p>
                <div className="flex flex-wrap gap-3 text-xs text-slate-500 line-through">
                  {session.players
                    .filter((p) => !p.isAlive)
                    .map((p) => (
                      <span key={p.id}>{p.name}</span>
                    ))}
                </div>
              </div>
            )}
          </div>
        </main>

        <div className="fixed bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-[#F4F6FA] via-[#F4F6FA]/95 to-transparent dark:from-[#0B0F17] dark:via-[#0B0F17]/95 dark:to-transparent pt-6 pb-safe px-4 sm:px-6">
          <div className="max-w-4xl mx-auto">
            <button
              type="button"
              onClick={handleBeginVoting}
              className="w-full min-h-[52px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <VoteIcon className="w-4 h-4" />
              <span>Akhiri Diskusi &amp; Mulai Voting</span>
            </button>
          </div>
        </div>
        {exitModal}
      </div>
    );
  }

  /* ---------------- RENDER: PHASE 3 PRIVATE VOTING ---------------- */
  if (session.currentPhase === 'VOTING' && currentVoter) {
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {renderTopBar(session.revoteCandidateIds ? 'Voting Ulang (Seri)' : 'Pemungutan Suara')}
        <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-3 tabular-nums">
              <span>Suara masuk: {session.currentRoundVotes.length}/{votersList.length}</span>
              <span>Pemilih {session.activeVoterIndex + 1}</span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden mb-6">
              <div
                className="h-full bg-[#8B5CF6] transition-all duration-300"
                style={{
                  width: `${(session.currentRoundVotes.length / Math.max(1, votersList.length)) * 100}%`,
                }}
              />
            </div>

            {voteHandover ? (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 text-center animate-bayang-scale">
                <CheckCircle2 className="w-12 h-12 text-[#10B981] mx-auto mb-4" />
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Suara telah disimpan
                </h2>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
                  Berikan HP kepada pemilih berikutnya:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {votersList[session.activeVoterIndex + 1]?.name}
                  </strong>
                </p>
                <button
                  type="button"
                  onClick={handleNextVoterReady}
                  className="mt-7 w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm"
                >
                  Saya {votersList[session.activeVoterIndex + 1]?.name}, Lanjut Memilih
                </button>
              </div>
            ) : !voteCardUnlocked ? (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-8 text-center animate-bayang-scale">
                <div
                  className="w-16 h-16 rounded-2xl flex items-center justify-center text-white font-display font-bold text-2xl mx-auto"
                  style={{ backgroundColor: currentVoter.avatarColor }}
                >
                  {currentVoter.name.slice(0, 1).toUpperCase()}
                </div>
                <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Giliran memilih</p>
                <h2 className="mt-1 font-display text-3xl font-bold text-slate-900 dark:text-white">
                  {currentVoter.name}
                </h2>
                <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">
                  Pilihanmu tetap rahasia hingga semua pemain selesai memilih.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setVoteCardUnlocked(true);
                  }}
                  className="mt-7 w-full min-h-[52px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white font-semibold text-sm"
                >
                  Buka Daftar Voting
                </button>
              </div>
            ) : (
              <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 animate-bayang-enter">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                  Siapa yang kamu curigai?
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Pilih satu pemain sebagai tersangka, {currentVoter.name}.
                </p>

                <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {voteCandidates.map((cand) => {
                    const isSelf = cand.id === currentVoter.id;
                    const disabled = isSelf && !session.settings.allowSelfVote;
                    const selected = selectedVoteTarget === cand.id;
                    return (
                      <button
                        key={cand.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => {
                          playClick();
                          setSelectedVoteTarget(cand.id);
                        }}
                        className={`min-h-[58px] px-3.5 rounded-xl border flex items-center gap-3 text-left transition-colors ${
                          selected
                            ? 'bg-[#8B5CF6]/15 border-[#8B5CF6] text-slate-900 dark:text-white'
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
                        <span className="flex-1 text-sm font-semibold text-slate-900 dark:text-white truncate">
                          {cand.name}
                          {isSelf && <span className="ml-1.5 text-xs font-normal text-slate-500">(kamu)</span>}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={!selectedVoteTarget}
                  onClick={handleSubmitPrivateVote}
                  className="mt-6 w-full min-h-[52px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 text-white font-semibold text-sm transition-colors"
                >
                  Kirim Suara Rahasia
                </button>
              </div>
            )}
          </div>
        </main>
        {exitModal}
      </div>
    );
  }

  /* ---------------- RENDER: PHASE 4 VOTE RESULT ---------------- */
  if (session.currentPhase === 'VOTE_RESULT' && session.lastVoteResult) {
    const res = session.lastVoteResult;
    const sortedEntries = Object.entries(res.counts).sort((a, b) => b[1] - a[1]);
    const eliminatedPlayer = session.players.find((p) => p.id === res.eliminatedPlayerId);

    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {renderTopBar(`Hasil Voting Ronde ${res.round}`)}
        <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col justify-between gap-6">
          <div className="space-y-6 animate-bayang-enter">
            <div className="text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Total suara: {res.totalVotes}
              </p>
              <h1 className="mt-1 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                {res.resolution === 'REVOTE'
                  ? 'Suara seri! Voting ulang diperlukan.'
                  : res.resolution === 'NO_ELIMINATION'
                    ? 'Tidak ada pemain yang dieliminasi.'
                    : res.resolution === 'RANDOM'
                      ? `Seri diputus acak: ${eliminatedPlayer?.name}`
                      : `Suara terbanyak: ${eliminatedPlayer?.name}`}
              </h1>
            </div>

            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 space-y-4">
              {sortedEntries.map(([pid, count]) => {
                const p = session.players.find((x) => x.id === pid);
                const pct = res.totalVotes > 0 ? Math.round((count / res.totalVotes) * 100) : 0;
                const isElim = pid === res.eliminatedPlayerId;
                return (
                  <div key={pid} className="space-y-1.5">
                    <div className="flex items-center justify-between text-sm">
                      <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: p?.avatarColor || '#64748B' }}
                        />
                        {p?.name || 'Pemain'}
                        {isElim && (
                          <span className="text-xs font-medium text-rose-500">· Tereliminasi</span>
                        )}
                      </span>
                      <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                        {count} suara ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isElim ? 'bg-rose-500' : 'bg-[#3B82F6]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={handleProceedFromVoteResult}
            className="w-full min-h-[54px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm pb-safe"
          >
            {res.resolution === 'REVOTE'
              ? 'Mulai Voting Ulang'
              : res.eliminatedPlayerId
                ? 'Lihat Eliminasi'
                : 'Lanjut Diskusi Berikutnya'}
          </button>
        </main>
        {exitModal}
      </div>
    );
  }

  /* ---------------- RENDER: PHASE 5 ELIMINATION ---------------- */
  if (session.currentPhase === 'ELIMINATION') {
    const eliminated = session.players.find((p) => p.id === session.pendingEliminatedId);
    const isMrWhite = eliminated?.role === 'MR_WHITE';

    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {renderTopBar('Eliminasi')}
        <main className="flex-1 max-w-lg w-full mx-auto px-4 sm:px-6 py-8 flex flex-col items-center justify-center text-center gap-6">
          <div className="w-full rounded-3xl bg-white dark:bg-[#111827] border border-rose-500/40 p-8 animate-bayang-scale shadow-2xl">
            <div className="w-20 h-20 rounded-2xl bg-rose-500/12 text-rose-500 flex items-center justify-center mx-auto mb-5">
              <UserX className="w-10 h-10" />
            </div>
            <p className="text-xs font-medium text-rose-500">Pemain tereliminasi</p>
            <h1 className="mt-1 font-display text-3xl font-bold text-slate-900 dark:text-white">
              {eliminated?.name}
            </h1>

            {session.settings.revealRoleOnElimination && eliminated ? (
              <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Identitasnya adalah</p>
                <p className="mt-1 font-display text-2xl font-bold text-[#3B82F6] dark:text-[#60A5FA]">
                  {getRoleDisplayName(eliminated.role)}
                </p>
              </div>
            ) : (
              <p className="mt-5 text-sm text-slate-500 dark:text-slate-400">
                Perannya dirahasiakan sampai permainan berakhir.
              </p>
            )}

            {isMrWhite && (
              <div className="mt-5 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5 text-sm text-amber-700 dark:text-amber-300 flex items-start gap-2.5 text-left">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>Mr. White ditemukan! Ia mendapat satu kesempatan terakhir untuk menebak kata Warga.</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleProceedFromElimination}
              className="mt-7 w-full min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm"
            >
              {isMrWhite ? 'Berikan Kesempatan Tebakan' : 'Lanjutkan Permainan'}
            </button>
          </div>
        </main>
        {exitModal}
      </div>
    );
  }

  /* ---------------- RENDER: PHASE 6 MR. WHITE FINAL GUESS ---------------- */
  if (session.currentPhase === 'MR_WHITE_GUESS') {
    const eliminated = session.players.find((p) => p.id === session.pendingEliminatedId);
    return (
      <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
        {renderTopBar('Kesempatan Terakhir Mr. White')}
        <main className="flex-1 max-w-lg w-full mx-auto px-4 sm:px-6 py-8 flex flex-col justify-center">
          <div className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 p-7 sm:p-8 text-center animate-bayang-scale">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Kamu telah ditemukan!
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Namun, {eliminated?.name}, kamu masih punya satu kesempatan. Tebak kata rahasia Warga untuk menang sendiri!
            </p>

            <input
              type="text"
              value={mrWhiteGuessInput}
              onChange={(e) => setMrWhiteGuessInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSubmitMrWhiteGuess();
              }}
              placeholder="Ketik tebakan kata Warga..."
              autoFocus
              className="mt-6 w-full min-h-[52px] px-4 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-600 text-center text-base font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
            />

            {mrWhiteGuessFeedback && (
              <p className="mt-3 text-sm text-rose-500">{mrWhiteGuessFeedback}</p>
            )}

            <button
              type="button"
              onClick={handleSubmitMrWhiteGuess}
              className="mt-5 w-full min-h-[52px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] text-white font-semibold text-sm"
            >
              Kirim Tebakan
            </button>
          </div>
        </main>
        {exitModal}
      </div>
    );
  }

  /* ---------------- RENDER: PHASE 7 GAME OVER ---------------- */
  const winner = session.winner;
  const durationSec = Math.max(
    1,
    Math.round(((session.endedAt || Date.now()) - session.createdAt) / 1000),
  );
  const durMin = Math.floor(durationSec / 60);
  const durSecRem = durationSec % 60;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[#F4F6FA] dark:bg-[#0B0F17]">
      {renderTopBar('Permainan Selesai')}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 pb-28 space-y-6">
        <div className="rounded-3xl bg-gradient-to-b from-[#111D35] to-[#0E1420] border border-[#3B82F6]/40 p-7 sm:p-9 text-center text-white animate-bayang-scale">
          <div className="w-16 h-16 rounded-2xl bg-[#3B82F6]/20 text-[#60A5FA] flex items-center justify-center mx-auto mb-4">
            <Trophy className="w-8 h-8" />
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold">
            {winner?.label || 'Permainan Selesai'}
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-300 max-w-xl mx-auto">
            {winner?.description}
          </p>

          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-4 pt-6 border-t border-white/10 text-left sm:text-center">
            <div>
              <p className="text-xs text-slate-400">Kata Warga</p>
              <p className="mt-1 font-display font-bold text-lg text-[#93C5FD]">
                {session.civilianWord}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Kata Undercover</p>
              <p className="mt-1 font-display font-bold text-lg text-[#C4B5FD]">
                {session.undercoverWord}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Total Ronde</p>
              <p className="mt-1 font-mono font-bold text-lg tabular-nums">
                {session.currentRound}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-400">Durasi</p>
              <p className="mt-1 font-mono font-bold text-lg tabular-nums">
                {durMin}m {durSecRem}d
              </p>
            </div>
          </div>
        </div>

        {/* All player roles revealed */}
        <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-4">
            Pengungkapan Seluruh Peran
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {session.players.map((p) => {
              const isWinner = winner?.winnerIds.includes(p.id) ?? false;
              return (
                <div key={p.id} className="py-3 flex items-center gap-3">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-sm font-bold shrink-0"
                    style={{ backgroundColor: p.avatarColor }}
                  >
                    {p.name.slice(0, 1).toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {p.name}
                      {isWinner && (
                        <span className="ml-2 text-xs font-medium text-[#10B981]">· Menang</span>
                      )}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {getRoleDisplayName(p.role)}
                      {p.secretWord ? ` · ${p.secretWord}` : ' · Tanpa kata'}
                      {!p.isAlive ? ` · Eliminasi Ronde ${p.eliminatedRound ?? '?'}` : ''}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {session.votingHistory.length > 0 && (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-3">
              Riwayat Pemungutan Suara
            </h2>
            <div className="space-y-3 text-sm">
              {session.votingHistory.map((vh, i) => {
                const elim = session.players.find((p) => p.id === vh.eliminatedPlayerId);
                return (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-3 py-2 border-b last:border-b-0 border-slate-100 dark:border-slate-800"
                  >
                    <span className="text-slate-700 dark:text-slate-300 font-medium">
                      Ronde {vh.round}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {vh.totalVotes} suara ·{' '}
                      {elim ? `Eliminasi: ${elim.name}` : vh.wasTie ? 'Seri' : 'Tanpa eliminasi'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>

      <div className="fixed bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-[#F4F6FA] via-[#F4F6FA]/95 to-transparent dark:from-[#0B0F17] dark:via-[#0B0F17]/95 dark:to-transparent pt-6 pb-safe px-4 sm:px-6">
        <div className="max-w-4xl mx-auto grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => {
              playClick();
              onExitToMenu();
            }}
            className="min-h-[52px] rounded-xl bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-semibold text-sm"
          >
            Menu Utama
          </button>
          <button
            type="button"
            onClick={() => {
              playClick();
              onPlayAgain();
            }}
            className="min-h-[52px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm"
          >
            Main Lagi
          </button>
        </div>
      </div>
    </div>
  );
}
