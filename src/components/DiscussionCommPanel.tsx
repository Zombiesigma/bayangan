import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Headphones,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  Repeat2,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  getFirebaseErrorMessage,
  publishWebRtcAnswer,
  publishWebRtcCandidate,
  publishWebRtcListenerJoin,
  publishWebRtcOffer,
  publishWebRtcSessionState,
  sendOnlineClueMessage,
  sendOnlineRepeatRequest,
  subscribeOnlineClues,
  subscribeOnlineRepeatRequests,
  subscribeWebRtcAnswerForSpeaker,
  subscribeWebRtcCandidates,
  subscribeWebRtcListeners,
  subscribeWebRtcOfferForListener,
  subscribeWebRtcSpeakerState,
} from '../firebase/database';
import type {
  DiscussionCommMode,
  OnlineClueMessage,
  OnlinePlayerPublic,
  OnlineRepeatRequest,
} from '../types/game';
import { playClick, playError, playToggle } from '../utils/audio';

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

const MAX_REPEAT_REQUESTS = 2;

interface DiscussionCommPanelProps {
  roomCode: string;
  currentRound: number;
  activeSpeakerIndex: number;
  currentSpeaker: OnlinePlayerPublic;
  myUid: string;
  myName: string;
  myAvatarColor: string;
  isMyAlive: boolean;
  isHost: boolean;
  defaultCommMode: DiscussionCommMode;
  onHostChangeDefaultCommMode?: (mode: DiscussionCommMode) => void;
}

export function DiscussionCommPanel({
  roomCode,
  currentRound,
  activeSpeakerIndex,
  currentSpeaker,
  myUid,
  myName,
  myAvatarColor,
  isMyAlive,
  isHost,
  defaultCommMode,
  onHostChangeDefaultCommMode,
}: DiscussionCommPanelProps) {
  const isSpeaker = currentSpeaker.uid === myUid;
  const turnKey = `r${currentRound}_s${activeSpeakerIndex}_${currentSpeaker.uid}`;

  // Tab: local user can view either tab; Host can also sync default room mode
  const [activeTab, setActiveTab] = useState<DiscussionCommMode>(defaultCommMode);

  // Sync local tab when Host changes room default mode
  useEffect(() => {
    setActiveTab(defaultCommMode);
  }, [defaultCommMode]);

  // --- Shared Clue Chat State ---
  const [clues, setClues] = useState<OnlineClueMessage[]>([]);
  const [clueInput, setClueInput] = useState('');
  const [sendingClue, setSendingClue] = useState(false);
  const [commError, setCommError] = useState<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // --- Repeat Request State (2x limit per listener per turn) ---
  const [repeatRequests, setRepeatRequests] = useState<Record<string, OnlineRepeatRequest>>({});
  const [requestingRepeat, setRequestingRepeat] = useState(false);
  const [dismissedRepeatTs, setDismissedRepeatTs] = useState<number>(0);
  const lastAlertTsRef = useRef<number>(0);

  // --- WebRTC Voice State ---
  const [speakerActive, setSpeakerActive] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [micStarting, setMicStarting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [connectedListenerCount, setConnectedListenerCount] = useState(0);
  const [listenerConnState, setListenerConnState] = useState<
    'waiting' | 'connecting' | 'connected' | 'muted' | 'error'
  >('waiting');
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [speakerDeafened, setSpeakerDeafened] = useState(false);
  const speakerDeafenedRef = useRef(false);
  useEffect(() => {
    speakerDeafenedRef.current = speakerDeafened;
  }, [speakerDeafened]);

  // Refs for WebRTC cleanup
  const localStreamRef = useRef<MediaStream | null>(null);
  const speakerPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const speakerUnsubsRef = useRef<Map<string, Array<() => void>>>(new Map());
  const listenerPeerRef = useRef<RTCPeerConnection | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);
  const listenerOfferTsRef = useRef<number>(0);
  const pendingListenerIceRef = useRef<RTCIceCandidateInit[]>([]);

  // Reset UI states cleanly on speaker turn change
  useEffect(() => {
    setCommError(null);
    setClueInput('');
    setDismissedRepeatTs(0);
    lastAlertTsRef.current = 0;
    listenerOfferTsRef.current = 0;
    pendingListenerIceRef.current = [];
  }, [turnKey]);

  // Subscribe to Clue Chat messages for the whole room
  useEffect(() => {
    const unsub = subscribeOnlineClues(roomCode, (list) => {
      setClues(list);
    });
    return () => unsub();
  }, [roomCode]);

  // Auto-scroll clue chat to newest message
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [clues.length, activeTab]);

  // Subscribe to Repeat Requests for THIS speaker turn
  useEffect(() => {
    const unsub = subscribeOnlineRepeatRequests(roomCode, turnKey, (reqs) => {
      setRepeatRequests(reqs);
      const newest = Object.values(reqs).reduce(
        (acc, r) => (r.timestamp > acc ? r.timestamp : acc),
        0,
      );
      if (isSpeaker && newest > lastAlertTsRef.current && lastAlertTsRef.current !== 0) {
        playToggle(true);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate([90, 50, 90]);
          } catch {
            // Ignore vibration failures
          }
        }
      }
      if (newest > 0) {
        lastAlertTsRef.current = newest;
      }
    });
    return () => unsub();
  }, [roomCode, turnKey, isSpeaker]);

  // Helper: teardown speaker broadcast completely
  const stopSpeakerBroadcast = useMemo(
    () => (updateDb = true) => {
      if (levelRafRef.current !== null) {
        cancelAnimationFrame(levelRafRef.current);
        levelRafRef.current = null;
      }
      if (audioCtxRef.current) {
        void audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      speakerUnsubsRef.current.forEach((unsubs) => {
        unsubs.forEach((fn) => fn());
      });
      speakerUnsubsRef.current.clear();

      speakerPeersRef.current.forEach((pc) => {
        try {
          pc.close();
        } catch {
          // Ignore close errors
        }
      });
      speakerPeersRef.current.clear();

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }

      setMicActive(false);
      setMicMuted(false);
      setMicLevel(0);
      setConnectedListenerCount(0);

      if (updateDb) {
        void publishWebRtcSessionState(roomCode, turnKey, myUid, false).catch(() => {});
      }
    },
    [roomCode, turnKey, myUid],
  );

  // Stop speaker broadcast when leaving turn or unmounting
  useEffect(() => {
    return () => {
      if (isSpeaker) {
        stopSpeakerBroadcast(true);
      }
    };
  }, [isSpeaker, stopSpeakerBroadcast]);

  // Subscribe to WebRTC speaker active state for listeners
  useEffect(() => {
    const unsub = subscribeWebRtcSpeakerState(roomCode, turnKey, (state) => {
      const isActive = Boolean(state && state.active && state.uid === currentSpeaker.uid);
      setSpeakerActive(isActive);
      if (!isSpeaker && !isActive) {
        setListenerConnState('waiting');
      }
    });
    return () => unsub();
  }, [roomCode, turnKey, currentSpeaker.uid, isSpeaker]);

  // Audio meter loop for active speaker
  const startAudioMeter = (stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setMicLevel(Math.min(1, avg / 55));
        levelRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Meter is optional decoration; skip cleanly
    }
  };

  // Start Speaker WebRTC Broadcast (Strict: ONLY active speaker calls this!)
  const handleStartSpeakerMic = async () => {
    if (!isSpeaker || micActive || micStarting) return;
    playClick();
    setCommError(null);
    setMicStarting(true);

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Browser ini tidak mendukung akses mikrofon WebRTC. Gunakan Mode Chat Petunjuk sebagai alternatif.',
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      localStreamRef.current = stream;
      setMicActive(true);
      setMicMuted(false);
      startAudioMeter(stream);

      await publishWebRtcSessionState(roomCode, turnKey, myUid, true);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Izin mikrofon ditolak. Aktifkan izin mikrofon di browser atau gunakan Mode Chat Petunjuk.'
          : err instanceof Error && err.name === 'NotFoundError'
            ? 'Mikrofon tidak ditemukan di perangkat ini. Gunakan Mode Chat Petunjuk.'
            : getFirebaseErrorMessage(err);
      setCommError(msg);
      playError();
      stopSpeakerBroadcast(false);
    } finally {
      setMicStarting(false);
    }
  };

  // Toggle Speaker Mute (keep peer connections alive!)
  const handleToggleSpeakerMute = () => {
    if (!isSpeaker || !localStreamRef.current) return;
    const nextMuted = !micMuted;
    playToggle(!nextMuted);
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  };

  // Speaker Peer Manager: automatically connects to every listener joining this turn
  useEffect(() => {
    if (!isSpeaker || !micActive || !localStreamRef.current) return;

    const updateConnectedCount = () => {
      let count = 0;
      speakerPeersRef.current.forEach((pc) => {
        if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected') {
          count += 1;
        }
      });
      setConnectedListenerCount(count);
    };

    const connectToListener = async (listenerUid: string) => {
      if (listenerUid === myUid) return;
      if (speakerPeersRef.current.has(listenerUid)) return;
      const stream = localStreamRef.current;
      if (!stream) return;

      const pc = new RTCPeerConnection(RTC_CONFIG);
      speakerPeersRef.current.set(listenerUid, pc);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      const pendingIce: RTCIceCandidateInit[] = [];

      pc.onicecandidate = (evt) => {
        if (evt.candidate) {
          void publishWebRtcCandidate(
            roomCode,
            turnKey,
            `s_${listenerUid}`,
            evt.candidate.toJSON(),
          ).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        updateConnectedCount();
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          // Clean up failed peer so retry is possible
          if (speakerPeersRef.current.get(listenerUid) === pc) {
            speakerPeersRef.current.delete(listenerUid);
          }
        }
      };

      const unsubAnswer = subscribeWebRtcAnswerForSpeaker(
        roomCode,
        turnKey,
        listenerUid,
        (answer) => {
          if (!answer || pc.signalingState === 'closed') return;
          if (pc.currentRemoteDescription) return;
          void pc
            .setRemoteDescription(new RTCSessionDescription({ type: answer.type, sdp: answer.sdp }))
            .then(() => {
              while (pendingIce.length > 0) {
                const cand = pendingIce.shift();
                if (cand) void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
              }
            })
            .catch(() => {});
        },
      );

      const unsubCand = subscribeWebRtcCandidates(
        roomCode,
        turnKey,
        `l_${listenerUid}`,
        (cand) => {
          if (pc.signalingState === 'closed') return;
          if (pc.remoteDescription) {
            void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            pendingIce.push(cand);
          }
        },
      );

      speakerUnsubsRef.current.set(listenerUid, [unsubAnswer, unsubCand]);

      try {
        const offer = await pc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
        await pc.setLocalDescription(offer);
        await publishWebRtcOffer(roomCode, turnKey, listenerUid, offer);
      } catch {
        // Ignore offer failure on quick turn transition
      }
    };

    const unsubListeners = subscribeWebRtcListeners(roomCode, turnKey, (listenerUids) => {
      listenerUids.forEach((uid) => {
        void connectToListener(uid);
      });
    });

    return () => {
      unsubListeners();
    };
  }, [isSpeaker, micActive, roomCode, turnKey, myUid]);

  // Listener Receive-Only Peer: NEVER accesses microphone!
  useEffect(() => {
    if (isSpeaker) return;

    let cancelled = false;
    void publishWebRtcListenerJoin(roomCode, turnKey, myUid).catch(() => {});

    const cleanupListenerPeer = () => {
      if (listenerPeerRef.current) {
        try {
          listenerPeerRef.current.close();
        } catch {
          // Ignore close errors
        }
        listenerPeerRef.current = null;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = null;
      }
      remoteStreamRef.current = null;
      pendingListenerIceRef.current = [];
    };

    const unsubOffer = subscribeWebRtcOfferForListener(
      roomCode,
      turnKey,
      myUid,
      (offer) => {
        if (cancelled || !offer) return;
        if (offer.ts === listenerOfferTsRef.current) return;
        listenerOfferTsRef.current = offer.ts;

        cleanupListenerPeer();
        setListenerConnState('connecting');

        const pc = new RTCPeerConnection(RTC_CONFIG);
        listenerPeerRef.current = pc;

        pc.onicecandidate = (evt) => {
          if (evt.candidate) {
            void publishWebRtcCandidate(
              roomCode,
              turnKey,
              `l_${myUid}`,
              evt.candidate.toJSON(),
            ).catch(() => {});
          }
        };

        pc.ontrack = (evt) => {
          const stream = evt.streams[0];
          if (!stream) return;
          remoteStreamRef.current = stream;
          if (remoteAudioRef.current) {
            remoteAudioRef.current.srcObject = stream;
            remoteAudioRef.current.muted = speakerDeafenedRef.current;
            void remoteAudioRef.current
              .play()
              .then(() => {
                setAudioBlocked(false);
                setListenerConnState('connected');
              })
              .catch(() => {
                setAudioBlocked(true);
                setListenerConnState('connected');
              });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setListenerConnState('connected');
          } else if (pc.connectionState === 'failed') {
            setListenerConnState('error');
          } else if (pc.connectionState === 'disconnected') {
            setListenerConnState('waiting');
          }
        };

        void pc
          .setRemoteDescription(new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }))
          .then(async () => {
            while (pendingListenerIceRef.current.length > 0) {
              const cand = pendingListenerIceRef.current.shift();
              if (cand) await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await publishWebRtcAnswer(roomCode, turnKey, myUid, answer);
          })
          .catch(() => {
            if (!cancelled) setListenerConnState('error');
          });
      },
    );

    const unsubSpeakerCand = subscribeWebRtcCandidates(
      roomCode,
      turnKey,
      `s_${myUid}`,
      (cand) => {
        const pc = listenerPeerRef.current;
        if (pc && pc.remoteDescription && pc.signalingState !== 'closed') {
          void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        } else {
          pendingListenerIceRef.current.push(cand);
        }
      },
    );

    return () => {
      cancelled = true;
      unsubOffer();
      unsubSpeakerCand();
      cleanupListenerPeer();
    };
  }, [isSpeaker, roomCode, turnKey, myUid]);

  // Keep muted property synchronized on remote audio element
  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.muted = speakerDeafened;
    }
  }, [speakerDeafened]);

  const handleEnableRemoteAudio = () => {
    playClick();
    if (!remoteAudioRef.current) return;
    if (remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
    }
    remoteAudioRef.current.muted = false;
    setSpeakerDeafened(false);
    void remoteAudioRef.current
      .play()
      .then(() => setAudioBlocked(false))
      .catch(() => setAudioBlocked(true));
  };

  // --- Send Clue Message (Strict: speaker only!) ---
  const handleSendClue = async () => {
    if (!isSpeaker || sendingClue) return;
    const text = clueInput.trim();
    if (!text) return;
    playClick();
    setCommError(null);
    setSendingClue(true);
    try {
      await sendOnlineClueMessage(roomCode, {
        turnKey,
        round: currentRound,
        senderUid: myUid,
        senderName: myName,
        avatarColor: myAvatarColor,
        text,
        timestamp: Date.now(),
      });
      setClueInput('');
    } catch (err) {
      setCommError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setSendingClue(false);
    }
  };

  // --- Request Repeat Clue (Strict: listener only, max 2x per turn!) ---
  const myRepeatCount = repeatRequests[myUid]?.count || 0;
  const repeatsRemaining = Math.max(0, MAX_REPEAT_REQUESTS - myRepeatCount);

  const handleRequestRepeat = async () => {
    if (isSpeaker || !isMyAlive || repeatsRemaining <= 0 || requestingRepeat) return;
    playToggle(true);
    setCommError(null);
    setRequestingRepeat(true);
    try {
      await sendOnlineRepeatRequest(
        roomCode,
        turnKey,
        myUid,
        myName,
        myRepeatCount + 1,
      );
    } catch (err) {
      setCommError(getFirebaseErrorMessage(err));
      playError();
    } finally {
      setRequestingRepeat(false);
    }
  };

  const latestRepeatList = useMemo(
    () =>
      Object.values(repeatRequests)
        .filter((r) => r.timestamp > dismissedRepeatTs)
        .sort((a, b) => b.timestamp - a.timestamp),
    [repeatRequests, dismissedRepeatTs],
  );

  const latestOverallRepeatTs = useMemo(
    () => Object.values(repeatRequests).reduce((m, r) => (r.timestamp > m ? r.timestamp : m), 0),
    [repeatRequests],
  );

  const currentTurnClues = clues.filter((c) => c.turnKey === turnKey);

  return (
    <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
      {/* Hidden audio output element for listeners (receive-only WebRTC) */}
      {!isSpeaker && <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />}

      {/* Mode Switcher Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            data-silent="true"
            onClick={() => {
              playClick();
              setActiveTab('VOICE');
              if (isHost && onHostChangeDefaultCommMode) {
                onHostChangeDefaultCommMode('VOICE');
              }
            }}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'VOICE'
                ? 'bg-[#3B82F6] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Suara (WebRTC)</span>
          </button>
          <button
            type="button"
            data-silent="true"
            onClick={() => {
              playClick();
              setActiveTab('CHAT');
              if (isHost && onHostChangeDefaultCommMode) {
                onHostChangeDefaultCommMode('CHAT');
              }
            }}
            className={`min-h-[40px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'CHAT'
                ? 'bg-[#8B5CF6] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Chat ({clues.length})</span>
          </button>
        </div>

        <span className="text-[11px] text-slate-500 dark:text-slate-400 text-center sm:text-right">
          {isSpeaker
            ? 'Hanya kamu yang bisa bicara/kirim petunjuk'
            : `Mode pendengar · Mendengarkan ${currentSpeaker.name}`}
        </span>
      </div>

      {/* Prominent Repeat Request Banner (Speaker sees immediately!) */}
      {latestRepeatList.length > 0 && (
        <div
          role="status"
          className="rounded-xl bg-amber-500/12 border border-amber-500/40 p-3.5 flex items-start justify-between gap-3 animate-bayang-scale"
        >
          <div className="flex items-start gap-2.5 text-left">
            <Repeat2 className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm text-amber-800 dark:text-amber-200 space-y-0.5">
              <p className="font-semibold">
                {latestRepeatList[0].requesterName} meminta pengulangan kata! (
                {latestRepeatList[0].count}/{MAX_REPEAT_REQUESTS})
              </p>
              <p className="text-[11px] sm:text-xs text-amber-700/80 dark:text-amber-300/80">
                {isSpeaker
                  ? `Ulangi petunjukmu sekarang agar ${latestRepeatList[0].requesterName} bisa mendengarnya jelas.`
                  : `Menunggu ${currentSpeaker.name} mengulang petunjuknya...`}
              </p>
            </div>
          </div>
          {isSpeaker && (
            <button
              type="button"
              onClick={() => {
                playClick();
                setDismissedRepeatTs(latestOverallRepeatTs);
              }}
              className="text-xs font-semibold text-amber-700 dark:text-amber-300 underline shrink-0"
            >
              Oke
            </button>
          )}
        </div>
      )}

      {commError && (
        <div
          role="alert"
          className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{commError}</span>
        </div>
      )}

      {/* ---------------- TAB 1: VOICE MODE (WEBRTC SPEAKER -> LISTENERS) ---------------- */}
      {activeTab === 'VOICE' && (
        <div className="space-y-4">
          {isSpeaker ? (
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 text-center space-y-4">
              <div className="flex flex-col items-center gap-2">
                <div
                  className={`w-16 h-16 rounded-2xl flex items-center justify-center transition-all ${
                    micActive && !micMuted
                      ? 'bg-[#3B82F6] text-white shadow-lg shadow-[#3B82F6]/30'
                      : micActive && micMuted
                        ? 'bg-amber-500/15 text-amber-500'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {micActive && micMuted ? (
                    <MicOff className="w-7 h-7" />
                  ) : (
                    <Mic className="w-7 h-7" />
                  )}
                </div>

                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {!micActive
                      ? 'Giliranmu Berbicara!'
                      : micMuted
                        ? 'Mikrofon Dibisukan'
                        : 'Suaramu Sedang Disiarkan Langsung'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {!micActive
                      ? 'Aktifkan mikrofon agar teman di luar kota/pulau dapat mendengar petunjukmu.'
                      : `${connectedListenerCount} pendengar terhubung secara langsung.`}
                  </p>
                </div>
              </div>

              {/* Live mic level meter */}
              {micActive && (
                <div className="max-w-xs mx-auto space-y-1">
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-75 ${
                        micMuted ? 'bg-slate-400' : 'bg-[#10B981]'
                      }`}
                      style={{ width: `${micMuted ? 0 : Math.max(4, Math.round(micLevel * 100))}%` }}
                    />
                  </div>
                  <p className="text-[11px] font-mono text-slate-400">
                    {micMuted ? 'Mic nonaktif' : 'Indikator suara aktif'}
                  </p>
                </div>
              )}

              {/* Controls */}
              {!micActive ? (
                <button
                  type="button"
                  data-silent="true"
                  disabled={micStarting}
                  onClick={() => void handleStartSpeakerMic()}
                  className="w-full min-h-[50px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  {micStarting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                  <span>{micStarting ? 'Mengakses Mikrofon...' : 'Mulai Bicara (Aktifkan Mic)'}</span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    data-silent="true"
                    onClick={handleToggleSpeakerMute}
                    className={`min-h-[48px] rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 ${
                      micMuted
                        ? 'bg-amber-500 text-white hover:bg-amber-600'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {micMuted ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                    <span>{micMuted ? 'Nyalakan Mic' : 'Bisukan Mic'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playClick();
                      stopSpeakerBroadcast(true);
                    }}
                    className="min-h-[48px] rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 font-semibold text-xs sm:text-sm flex items-center justify-center gap-2"
                  >
                    <span>Matikan Mic</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Listener View — Strictly Receive-Only, zero microphone access! */
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 text-center space-y-4">
              <div className="flex flex-col items-center gap-2">
                <div
                  className={`w-16 h-16 rounded-2xl flex items-center justify-center ${
                    speakerActive && listenerConnState === 'connected'
                      ? 'bg-[#10B981]/15 text-[#10B981]'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Headphones className="w-7 h-7" />
                </div>

                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    {speakerActive
                      ? listenerConnState === 'connected'
                        ? `Mendengarkan ${currentSpeaker.name}`
                        : `Menghubungkan ke suara ${currentSpeaker.name}...`
                      : `Menunggu ${currentSpeaker.name} mengaktifkan mikrofon`}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Mikrofonmu terkunci otomatis selama giliran {currentSpeaker.name}.
                  </p>
                </div>
              </div>

              {audioBlocked && (
                <button
                  type="button"
                  onClick={handleEnableRemoteAudio}
                  className="w-full min-h-[48px] rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Ketuk untuk Mengaktifkan Suara</span>
                </button>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  data-silent="true"
                  onClick={() => {
                    const next = !speakerDeafened;
                    playToggle(!next);
                    setSpeakerDeafened(next);
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                >
                  {speakerDeafened ? (
                    <>
                      <VolumeX className="w-4 h-4 text-rose-500" />
                      <span>Suara Dimatikan</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4 text-[#10B981]" />
                      <span>Speaker Aktif</span>
                    </>
                  )}
                </button>

                {listenerConnState === 'error' && (
                  <span className="text-xs text-rose-500">
                    Koneksi suara terganggu — gunakan tab Chat jika perlu.
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Quick preview of latest typed clue on current turn */}
          {currentTurnClues.length > 0 && (
            <div className="rounded-xl bg-[#8B5CF6]/10 border border-[#8B5CF6]/30 px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-200">
              <span className="font-semibold text-[#8B5CF6] dark:text-[#C4B5FD]">
                Petunjuk tertulis {currentSpeaker.name}:{' '}
              </span>
              <span>&ldquo;{currentTurnClues[currentTurnClues.length - 1].text}&rdquo;</span>
            </div>
          )}
        </div>
      )}

      {/* ---------------- TAB 2: CHAT PETUNJUK (SPEAKER-ONLY SEND) ---------------- */}
      {activeTab === 'CHAT' && (
        <div className="space-y-3">
          <div className="max-h-60 overflow-y-auto rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
            {clues.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Belum ada petunjuk tertulis. {currentSpeaker.name} dapat mengetik petunjuk di bawah.
              </p>
            ) : (
              clues.map((c) => {
                const isMine = c.senderUid === myUid;
                return (
                  <div
                    key={c.id}
                    className={`flex items-start gap-2.5 ${isMine ? 'flex-row-reverse text-right' : ''}`}
                  >
                    <div
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-[11px] font-bold shrink-0"
                      style={{ backgroundColor: c.avatarColor }}
                    >
                      {c.senderName.slice(0, 1).toUpperCase()}
                    </div>
                    <div
                      className={`max-w-[82%] rounded-xl px-3 py-2 text-xs sm:text-sm ${
                        isMine
                          ? 'bg-[#3B82F6] text-white'
                          : 'bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      <p
                        className={`text-[10px] font-medium mb-0.5 ${
                          isMine ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {c.senderName} · Ronde {c.round}
                      </p>
                      <p className="break-words">{c.text}</p>
                    </div>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          {isSpeaker ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={clueInput}
                onChange={(e) => setClueInput(e.target.value.slice(0, 200))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSendClue();
                }}
                placeholder="Ketik petunjuk singkatmu..."
                className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#8B5CF6]"
              />
              <button
                type="button"
                disabled={sendingClue || !clueInput.trim()}
                onClick={() => void handleSendClue()}
                className="min-h-[46px] px-4 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 text-white text-sm font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            </div>
          ) : (
            <div className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Hanya <strong className="mx-1 text-slate-700 dark:text-slate-200">{currentSpeaker.name}</strong> yang dapat mengirim petunjuk pada giliran ini.
            </div>
          )}
        </div>
      )}

      {/* ---------------- REPEAT REQUEST BUTTON (LISTENERS ONLY — MAX 2X PER TURN) ---------------- */}
      {!isSpeaker && isMyAlive && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Kurang jelas mendengar petunjuk {currentSpeaker.name}?
          </div>
          <button
            type="button"
            data-silent="true"
            disabled={repeatsRemaining <= 0 || requestingRepeat}
            onClick={() => void handleRequestRepeat()}
            className={`min-h-[44px] px-4 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors shrink-0 ${
              repeatsRemaining > 0
                ? 'bg-amber-500 hover:bg-amber-600 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
            }`}
          >
            {requestingRepeat ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Repeat2 className="w-4 h-4" />
            )}
            <span>
              {repeatsRemaining > 0
                ? `Minta Ulang Kata (Sisa: ${repeatsRemaining}/${MAX_REPEAT_REQUESTS})`
                : `Batas Minta Ulang Habis (0/${MAX_REPEAT_REQUESTS})`}
            </span>
          </button>
        </div>
      )}

      {/* Subtle summary of repeat requests used on current turn (visible to speaker & everyone) */}
      {Object.keys(repeatRequests).length > 0 && (
        <div className="flex flex-wrap gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          {Object.values(repeatRequests).map((r) => (
            <span
              key={r.requesterUid}
              className="px-2 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300"
            >
              {r.requesterName}: minta ulang {r.count}/{MAX_REPEAT_REQUESTS}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
