import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Headphones,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Repeat2,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  clearWebRtcPeerSignaling,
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
  subscribeWebRtcListenerMap,
  subscribeWebRtcOfferForListener,
  subscribeWebRtcSpeakerState,
} from '../firebase/database';
import {
  buildRtcConfiguration,
  fetchWebRtcIceConfig,
  readPeerDiagnostics,
  type SelectedCandidateStats,
  type WebRtcIceConfigResponse,
} from '../utils/webrtcConfig';
import type {
  DiscussionCommMode,
  OnlineClueMessage,
  OnlinePlayerPublic,
  OnlineRepeatRequest,
} from '../types/game';
import { playClick, playError, playToggle } from '../utils/audio';

const MAX_REPEAT_REQUESTS = 2;
const MAX_RECONNECT_ATTEMPTS = 3;
const CONNECT_TIMEOUT_MS = 12_000;

interface DiagnosticsState {
  iceGatheringState: string;
  iceConnectionState: string;
  peerConnectionState: string;
  candidateType: SelectedCandidateStats['candidateType'];
  remoteCandidateType: SelectedCandidateStats['remoteCandidateType'];
  protocol: string;
  rttMs: number | null;
  bytesTransferred: number;
  audioFlowing: boolean;
  turnConfigured: boolean;
  turnMode: WebRtcIceConfigResponse['turnMode'];
  transports: { udp: boolean; tcp: boolean; tls: boolean };
  reconnectAttempts: number;
  signalingStatus: 'idle' | 'ready' | 'reconnecting' | 'error';
  lastEvent: string;
}

const INITIAL_DIAG: DiagnosticsState = {
  iceGatheringState: 'new',
  iceConnectionState: 'new',
  peerConnectionState: 'new',
  candidateType: 'unknown',
  remoteCandidateType: 'unknown',
  protocol: '-',
  rttMs: null,
  bytesTransferred: 0,
  audioFlowing: false,
  turnConfigured: false,
  turnMode: 'unconfigured',
  transports: { udp: false, tcp: false, tls: false },
  reconnectAttempts: 0,
  signalingStatus: 'idle',
  lastEvent: 'Menunggu sesi suara',
};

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
  const [diagOpen, setDiagOpen] = useState(false);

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
  const [iceConfig, setIceConfig] = useState<WebRtcIceConfigResponse | null>(null);
  const [speakerActive, setSpeakerActive] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [micStarting, setMicStarting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [connectedListenerCount, setConnectedListenerCount] = useState(0);
  const [listenerConnState, setListenerConnState] = useState<
    'waiting' | 'connecting' | 'connected' | 'reconnecting' | 'error'
  >('waiting');
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [speakerDeafened, setSpeakerDeafened] = useState(false);
  const [diag, setDiag] = useState<DiagnosticsState>(INITIAL_DIAG);

  const speakerDeafenedRef = useRef(false);
  useEffect(() => {
    speakerDeafenedRef.current = speakerDeafened;
  }, [speakerDeafened]);

  // Refs for WebRTC lifecycle & anti-duplication
  const localStreamRef = useRef<MediaStream | null>(null);
  const iceConfigRef = useRef<WebRtcIceConfigResponse | null>(null);
  const speakerPeersRef = useRef<
    Map<
      string,
      {
        pc: RTCPeerConnection;
        offerId: string;
        seenCandidates: Set<string>;
        pendingIce: RTCIceCandidateInit[];
        reconnectCount: number;
        lastListenerTs: number;
        relayOnly: boolean;
      }
    >
  >(new Map());
  const speakerUnsubsRef = useRef<Map<string, Array<() => void>>>(new Map());
  const speakerTimersRef = useRef<Map<string, number>>(new Map());

  const listenerPeerRef = useRef<RTCPeerConnection | null>(null);
  const listenerOfferIdRef = useRef<string | null>(null);
  const listenerSeenCandidatesRef = useRef<Set<string>>(new Set());
  const pendingListenerIceRef = useRef<RTCIceCandidateInit[]>([]);
  const listenerReconnectRef = useRef<number>(0);
  const listenerTimeoutRef = useRef<number | null>(null);
  const listenerRetryTimerRef = useRef<number | null>(null);

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);

  // Fetch backend ICE/TURN config (cached until 5m before TTL expiry)
  useEffect(() => {
    let active = true;
    void fetchWebRtcIceConfig(roomCode, myUid).then((cfg) => {
      if (!active) return;
      iceConfigRef.current = cfg;
      setIceConfig(cfg);
      setDiag((d) => ({
        ...d,
        turnConfigured: cfg.turnConfigured,
        turnMode: cfg.turnMode,
        transports: cfg.transports,
        lastEvent: cfg.turnConfigured
          ? 'Konfigurasi TURN/STUN siap'
          : 'Mode STUN saja (TURN belum diatur di server)',
      }));
    });
    return () => {
      active = false;
    };
  }, [roomCode, myUid]);

  // Reset UI states cleanly on speaker turn change
  useEffect(() => {
    setCommError(null);
    setClueInput('');
    setDismissedRepeatTs(0);
    lastAlertTsRef.current = 0;
    listenerOfferIdRef.current = null;
    listenerSeenCandidatesRef.current.clear();
    pendingListenerIceRef.current = [];
    listenerReconnectRef.current = 0;
    setDiag((d) => ({
      ...INITIAL_DIAG,
      turnConfigured: d.turnConfigured,
      turnMode: d.turnMode,
      transports: d.transports,
      lastEvent: `Giliran baru: ${currentSpeaker.name}`,
    }));
  }, [turnKey, currentSpeaker.name]);

  // Subscribe to Clue Chat messages
  useEffect(() => {
    const unsub = subscribeOnlineClues(roomCode, (list) => {
      setClues(list);
    });
    return () => unsub();
  }, [roomCode]);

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

  // Safe speaker peer teardown helper
  const closeSpeakerPeer = useMemo(
    () => (listenerUid: string) => {
      const timer = speakerTimersRef.current.get(listenerUid);
      if (timer) {
        window.clearTimeout(timer);
        speakerTimersRef.current.delete(listenerUid);
      }
      const unsubs = speakerUnsubsRef.current.get(listenerUid);
      if (unsubs) {
        unsubs.forEach((fn) => fn());
        speakerUnsubsRef.current.delete(listenerUid);
      }
      const entry = speakerPeersRef.current.get(listenerUid);
      if (entry) {
        try {
          entry.pc.close();
        } catch {
          // Ignore close errors
        }
        speakerPeersRef.current.delete(listenerUid);
      }
    },
    [],
  );

  // Full speaker broadcast teardown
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
      Array.from(speakerPeersRef.current.keys()).forEach((uid) => {
        closeSpeakerPeer(uid);
      });
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      setMicActive(false);
      setMicMuted(false);
      setMicLevel(0);
      setConnectedListenerCount(0);
      setDiag((d) => ({
        ...d,
        peerConnectionState: 'closed',
        audioFlowing: false,
        lastEvent: 'Mikrofon dihentikan',
      }));
      if (updateDb) {
        void publishWebRtcSessionState(roomCode, turnKey, myUid, false).catch(() => {});
      }
    },
    [closeSpeakerPeer, roomCode, turnKey, myUid],
  );

  useEffect(() => {
    return () => {
      if (isSpeaker) {
        stopSpeakerBroadcast(true);
      }
    };
  }, [isSpeaker, stopSpeakerBroadcast]);

  // Subscribe to speaker active state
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
        setMicLevel(Math.min(1, sum / data.length / 55));
        levelRafRef.current = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Optional visual meter
    }
  };

  // Start Speaker WebRTC Broadcast (Strict: ONLY active speaker!)
  const handleStartSpeakerMic = async () => {
    if (!isSpeaker || micActive || micStarting) return;
    playClick();
    setCommError(null);
    setMicStarting(true);

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'Browser ini tidak mendukung akses mikrofon WebRTC. Gunakan Mode Chat Petunjuk.',
        );
      }

      // Refresh ICE/TURN config right before broadcasting
      const cfg = await fetchWebRtcIceConfig(roomCode, myUid);
      iceConfigRef.current = cfg;
      setIceConfig(cfg);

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
      setDiag((d) => ({
        ...d,
        turnConfigured: cfg.turnConfigured,
        turnMode: cfg.turnMode,
        transports: cfg.transports,
        signalingStatus: 'ready',
        lastEvent: 'Mikrofon aktif, menunggu pendengar',
      }));

      await publishWebRtcSessionState(roomCode, turnKey, myUid, true);
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Izin mikrofon ditolak. Aktifkan izin mikrofon di browser atau gunakan Mode Chat.'
          : err instanceof Error && err.name === 'NotFoundError'
            ? 'Mikrofon tidak ditemukan di perangkat ini. Gunakan Mode Chat.'
            : getFirebaseErrorMessage(err);
      setCommError(msg);
      setDiag((d) => ({ ...d, signalingStatus: 'error', lastEvent: 'Gagal membuka mikrofon' }));
      playError();
      stopSpeakerBroadcast(false);
    } finally {
      setMicStarting(false);
    }
  };

  // Toggle Speaker Mute (keeps RTCPeerConnection alive!)
  const handleToggleSpeakerMute = () => {
    if (!isSpeaker || !localStreamRef.current) return;
    const nextMuted = !micMuted;
    playToggle(!nextMuted);
    localStreamRef.current.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  };

  // Speaker Peer Manager: versioned offers, deduplicated ICE, relay fallback, bounded ICE restart
  useEffect(() => {
    if (!isSpeaker || !micActive || !localStreamRef.current) return;

    const updateConnectedCount = () => {
      let count = 0;
      speakerPeersRef.current.forEach(({ pc }) => {
        if (pc.connectionState === 'connected' || pc.iceConnectionState === 'connected') {
          count += 1;
        }
      });
      setConnectedListenerCount(count);
    };

    const connectToListener = async (
      listenerUid: string,
      listenerTs: number,
      forceIceRestart = false,
      retryAttempt = 0,
    ) => {
      if (listenerUid === myUid) return;
      const stream = localStreamRef.current;
      if (!stream) return;

      const existing = speakerPeersRef.current.get(listenerUid);
      if (existing && !forceIceRestart && existing.lastListenerTs === listenerTs) {
        return;
      }

      if (retryAttempt > MAX_RECONNECT_ATTEMPTS) {
        setDiag((d) => ({
          ...d,
          signalingStatus: 'error',
          lastEvent: 'Batas percobaan reconnect tercapai',
        }));
        return;
      }

      const prevCount = existing?.reconnectCount ?? 0;
      const useRelayOnly = Boolean(
        iceConfigRef.current?.turnConfigured && retryAttempt >= 2,
      );

      // Tear down old peer & stale signaling cleanly before creating new offer
      if (existing) {
        closeSpeakerPeer(listenerUid);
        await clearWebRtcPeerSignaling(roomCode, turnKey, listenerUid);
      }

      const cfg =
        iceConfigRef.current || (await fetchWebRtcIceConfig(roomCode, myUid));
      iceConfigRef.current = cfg;

      const offerId = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const pc = new RTCPeerConnection(buildRtcConfiguration(cfg.iceServers, useRelayOnly));

      const entry = {
        pc,
        offerId,
        seenCandidates: new Set<string>(),
        pendingIce: [] as RTCIceCandidateInit[],
        reconnectCount: forceIceRestart ? Math.max(prevCount + 1, retryAttempt) : retryAttempt,
        lastListenerTs: listenerTs,
        relayOnly: useRelayOnly,
      };
      speakerPeersRef.current.set(listenerUid, entry);

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      const scheduleRetry = (reason: string) => {
        if (speakerPeersRef.current.get(listenerUid)?.offerId !== offerId) return;
        const nextAttempt = entry.reconnectCount + 1;
        if (nextAttempt > MAX_RECONNECT_ATTEMPTS) {
          setDiag((d) => ({
            ...d,
            signalingStatus: 'error',
            reconnectAttempts: entry.reconnectCount,
            lastEvent: `${reason} — batas retry habis`,
          }));
          return;
        }
        const delayMs = 1500 * Math.pow(2, nextAttempt - 1);
        setDiag((d) => ({
          ...d,
          signalingStatus: 'reconnecting',
          reconnectAttempts: nextAttempt,
          lastEvent: `${reason} — mencoba ulang (${nextAttempt}/${MAX_RECONNECT_ATTEMPTS})`,
        }));
        const timer = window.setTimeout(() => {
          void connectToListener(listenerUid, listenerTs, true, nextAttempt);
        }, delayMs);
        speakerTimersRef.current.set(listenerUid, timer);
      };

      pc.onicegatheringstatechange = () => {
        setDiag((d) => ({ ...d, iceGatheringState: pc.iceGatheringState }));
      };

      pc.onicecandidate = (evt) => {
        if (evt.candidate && speakerPeersRef.current.get(listenerUid)?.offerId === offerId) {
          void publishWebRtcCandidate(
            roomCode,
            turnKey,
            `s_${listenerUid}`,
            evt.candidate.toJSON(),
            offerId,
          ).catch(() => {});
        }
      };

      pc.oniceconnectionstatechange = () => {
        updateConnectedCount();
        setDiag((d) => ({ ...d, iceConnectionState: pc.iceConnectionState }));
        if (pc.iceConnectionState === 'failed') {
          scheduleRetry('ICE gagal (jaringan berbeda)');
        }
      };

      pc.onconnectionstatechange = () => {
        updateConnectedCount();
        setDiag((d) => ({
          ...d,
          peerConnectionState: pc.connectionState,
          signalingStatus: pc.connectionState === 'connected' ? 'ready' : d.signalingStatus,
          lastEvent:
            pc.connectionState === 'connected'
              ? useRelayOnly
                ? 'Terhubung via relay TURN'
                : 'Peer terhubung'
              : pc.connectionState,
        }));
        if (pc.connectionState === 'failed') {
          scheduleRetry('Koneksi peer terputus');
        }
      };

      // Connection timeout guard so speaker doesn't hang forever
      const timeoutId = window.setTimeout(() => {
        if (
          speakerPeersRef.current.get(listenerUid)?.offerId === offerId &&
          pc.connectionState !== 'connected' &&
          pc.iceConnectionState !== 'connected'
        ) {
          scheduleRetry('Timeout negosiasi');
        }
      }, CONNECT_TIMEOUT_MS);
      speakerTimersRef.current.set(listenerUid, timeoutId);

      const unsubAnswer = subscribeWebRtcAnswerForSpeaker(
        roomCode,
        turnKey,
        listenerUid,
        (answer) => {
          if (!answer || pc.signalingState === 'closed') return;
          if (answer.offerId && answer.offerId !== offerId) return; // Ignore stale answer
          if (pc.currentRemoteDescription) return;
          void pc
            .setRemoteDescription(new RTCSessionDescription({ type: answer.type, sdp: answer.sdp }))
            .then(() => {
              while (entry.pendingIce.length > 0) {
                const cand = entry.pendingIce.shift();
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
          if (cand.offerId && cand.offerId !== offerId) return; // Ignore stale candidate
          const key = `${cand.candidate || ''}|${cand.sdpMid || ''}|${cand.sdpMLineIndex ?? ''}`;
          if (entry.seenCandidates.has(key)) return;
          entry.seenCandidates.add(key);

          if (pc.remoteDescription) {
            void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            entry.pendingIce.push(cand);
          }
        },
      );

      speakerUnsubsRef.current.set(listenerUid, [unsubAnswer, unsubCand]);

      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: false,
          offerToReceiveVideo: false,
          iceRestart: forceIceRestart,
        });
        await pc.setLocalDescription(offer);
        await publishWebRtcOffer(roomCode, turnKey, listenerUid, offer, offerId);
        setDiag((d) => ({
          ...d,
          signalingStatus: 'ready',
          lastEvent: useRelayOnly ? 'Mengirim offer (TURN relay)' : 'Mengirim offer ke pendengar',
        }));
      } catch {
        scheduleRetry('Gagal membuat offer');
      }
    };

    const unsubListeners = subscribeWebRtcListenerMap(roomCode, turnKey, (listenerMap) => {
      Object.entries(listenerMap).forEach(([uid, ts]) => {
        const current = speakerPeersRef.current.get(uid);
        if (!current) {
          void connectToListener(uid, ts, false, 0);
        } else if (ts > current.lastListenerTs) {
          // Listener requested reconnect (e.g. switched Wi-Fi -> mobile data)
          void connectToListener(uid, ts, true, Math.min(current.reconnectCount + 1, MAX_RECONNECT_ATTEMPTS));
        }
      });
    });

    // Detect speaker network switches (Wi-Fi <-> mobile data)
    const handleSpeakerNetworkChange = () => {
      if (!navigator.onLine) {
        setDiag((d) => ({ ...d, lastEvent: 'Perangkat offline, menunggu jaringan...' }));
        return;
      }
      speakerPeersRef.current.forEach((entry, uid) => {
        if (entry.pc.connectionState !== 'connected') {
          void connectToListener(uid, entry.lastListenerTs, true, 1);
        }
      });
    };

    window.addEventListener('online', handleSpeakerNetworkChange);
    const navConn = (navigator as unknown as {
      connection?: { addEventListener?: (e: string, cb: () => void) => void; removeEventListener?: (e: string, cb: () => void) => void };
    }).connection;
    navConn?.addEventListener?.('change', handleSpeakerNetworkChange);

    // Periodic safe diagnostics polling on active speaker
    const statsInterval = window.setInterval(() => {
      const firstEntry = speakerPeersRef.current.values().next().value;
      if (!firstEntry) return;
      void readPeerDiagnostics(firstEntry.pc, 'send').then((stats) => {
        setDiag((d) => ({
          ...d,
          iceGatheringState: firstEntry.pc.iceGatheringState,
          iceConnectionState: firstEntry.pc.iceConnectionState,
          peerConnectionState: firstEntry.pc.connectionState,
          candidateType: stats.candidateType,
          remoteCandidateType: stats.remoteCandidateType,
          protocol: stats.protocol,
          rttMs: stats.currentRoundTripTimeMs,
          bytesTransferred: stats.bytesSent,
          audioFlowing: stats.audioFlowing,
        }));
      });
    }, 2000);

    return () => {
      unsubListeners();
      window.removeEventListener('online', handleSpeakerNetworkChange);
      navConn?.removeEventListener?.('change', handleSpeakerNetworkChange);
      window.clearInterval(statsInterval);
    };
  }, [isSpeaker, micActive, roomCode, turnKey, myUid, closeSpeakerPeer]);

  // Manual listener reconnect trigger
  const triggerListenerReconnect = (reason: string) => {
    if (isSpeaker) return;
    if (listenerReconnectRef.current >= MAX_RECONNECT_ATTEMPTS) {
      setListenerConnState('error');
      setDiag((d) => ({
        ...d,
        signalingStatus: 'error',
        lastEvent: `${reason} — batas reconnect habis`,
      }));
      return;
    }
    listenerReconnectRef.current += 1;
    setListenerConnState('reconnecting');
    setDiag((d) => ({
      ...d,
      signalingStatus: 'reconnecting',
      reconnectAttempts: listenerReconnectRef.current,
      lastEvent: `${reason} — meminta koneksi ulang (${listenerReconnectRef.current}/${MAX_RECONNECT_ATTEMPTS})`,
    }));
    void publishWebRtcListenerJoin(roomCode, turnKey, myUid).catch(() => {});
  };

  // Listener Receive-Only Peer: NEVER accesses microphone!
  useEffect(() => {
    if (isSpeaker) return;

    let cancelled = false;
    void publishWebRtcListenerJoin(roomCode, turnKey, myUid).catch(() => {});

    const clearTimers = () => {
      if (listenerTimeoutRef.current) {
        window.clearTimeout(listenerTimeoutRef.current);
        listenerTimeoutRef.current = null;
      }
      if (listenerRetryTimerRef.current) {
        window.clearTimeout(listenerRetryTimerRef.current);
        listenerRetryTimerRef.current = null;
      }
    };

    const cleanupListenerPeer = () => {
      clearTimers();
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
      listenerSeenCandidatesRef.current.clear();
    };

    const unsubOffer = subscribeWebRtcOfferForListener(
      roomCode,
      turnKey,
      myUid,
      (offer) => {
        if (cancelled || !offer) return;
        const incomingId = offer.offerId || String(offer.ts);
        if (incomingId === listenerOfferIdRef.current) return;
        listenerOfferIdRef.current = incomingId;

        cleanupListenerPeer();
        setListenerConnState('connecting');

        void (async () => {
          const cfg =
            iceConfigRef.current || (await fetchWebRtcIceConfig(roomCode, myUid));
          if (cancelled || listenerOfferIdRef.current !== incomingId) return;
          iceConfigRef.current = cfg;

          const pc = new RTCPeerConnection(buildRtcConfiguration(cfg.iceServers, false));
          listenerPeerRef.current = pc;

          pc.onicegatheringstatechange = () => {
            setDiag((d) => ({ ...d, iceGatheringState: pc.iceGatheringState }));
          };

          pc.onicecandidate = (evt) => {
            if (evt.candidate && listenerOfferIdRef.current === incomingId) {
              void publishWebRtcCandidate(
                roomCode,
                turnKey,
                `l_${myUid}`,
                evt.candidate.toJSON(),
                incomingId,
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

          pc.oniceconnectionstatechange = () => {
            setDiag((d) => ({ ...d, iceConnectionState: pc.iceConnectionState }));
            if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
              listenerReconnectRef.current = 0;
              if (listenerTimeoutRef.current) {
                window.clearTimeout(listenerTimeoutRef.current);
                listenerTimeoutRef.current = null;
              }
            } else if (pc.iceConnectionState === 'failed') {
              triggerListenerReconnect('Koneksi suara gagal (NAT/Firewall)');
            }
          };

          pc.onconnectionstatechange = () => {
            setDiag((d) => ({
              ...d,
              peerConnectionState: pc.connectionState,
              signalingStatus: pc.connectionState === 'connected' ? 'ready' : d.signalingStatus,
              lastEvent:
                pc.connectionState === 'connected' ? 'Terhubung ke pembicara' : pc.connectionState,
            }));
            if (pc.connectionState === 'connected') {
              setListenerConnState('connected');
              listenerReconnectRef.current = 0;
            } else if (pc.connectionState === 'failed') {
              triggerListenerReconnect('Sambungan terputus');
            }
          };

          // 12s connection timeout guard
          listenerTimeoutRef.current = window.setTimeout(() => {
            if (
              !cancelled &&
              listenerOfferIdRef.current === incomingId &&
              pc.connectionState !== 'connected' &&
              pc.iceConnectionState !== 'connected'
            ) {
              triggerListenerReconnect('Timeout menunggu audio');
            }
          }, CONNECT_TIMEOUT_MS);

          try {
            await pc.setRemoteDescription(
              new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }),
            );
            while (pendingListenerIceRef.current.length > 0) {
              const cand = pendingListenerIceRef.current.shift();
              if (cand) await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await publishWebRtcAnswer(roomCode, turnKey, myUid, answer, incomingId);
            setDiag((d) => ({
              ...d,
              signalingStatus: 'ready',
              lastEvent: 'Mengirim answer ke pembicara',
            }));
          } catch {
            if (!cancelled) triggerListenerReconnect('Negosiasi SDP gagal');
          }
        })();
      },
    );

    const unsubSpeakerCand = subscribeWebRtcCandidates(
      roomCode,
      turnKey,
      `s_${myUid}`,
      (cand) => {
        if (cand.offerId && listenerOfferIdRef.current && cand.offerId !== listenerOfferIdRef.current) {
          return;
        }
        const key = `${cand.candidate || ''}|${cand.sdpMid || ''}|${cand.sdpMLineIndex ?? ''}`;
        if (listenerSeenCandidatesRef.current.has(key)) return;
        listenerSeenCandidatesRef.current.add(key);

        const pc = listenerPeerRef.current;
        if (pc && pc.remoteDescription && pc.signalingState !== 'closed') {
          void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        } else {
          pendingListenerIceRef.current.push(cand);
        }
      },
    );

    // Network switching detection on listener (Wi-Fi <-> mobile data)
    const handleListenerNetworkChange = () => {
      if (!navigator.onLine) {
        setDiag((d) => ({ ...d, lastEvent: 'Perangkat offline, menunggu sinyal...' }));
        return;
      }
      if (listenerPeerRef.current?.connectionState !== 'connected') {
        listenerRetryTimerRef.current = window.setTimeout(() => {
          triggerListenerReconnect('Perpindahan jaringan terdeteksi');
        }, 800);
      }
    };

    window.addEventListener('online', handleListenerNetworkChange);
    const navConn = (navigator as unknown as {
      connection?: { addEventListener?: (e: string, cb: () => void) => void; removeEventListener?: (e: string, cb: () => void) => void };
    }).connection;
    navConn?.addEventListener?.('change', handleListenerNetworkChange);

    // Periodic safe diagnostics polling on listener
    const statsInterval = window.setInterval(() => {
      const pc = listenerPeerRef.current;
      if (!pc) return;
      void readPeerDiagnostics(pc, 'receive').then((stats) => {
        setDiag((d) => ({
          ...d,
          iceGatheringState: pc.iceGatheringState,
          iceConnectionState: pc.iceConnectionState,
          peerConnectionState: pc.connectionState,
          candidateType: stats.candidateType,
          remoteCandidateType: stats.remoteCandidateType,
          protocol: stats.protocol,
          rttMs: stats.currentRoundTripTimeMs,
          bytesTransferred: stats.bytesReceived,
          audioFlowing: stats.audioFlowing,
        }));
      });
    }, 2000);

    return () => {
      cancelled = true;
      unsubOffer();
      unsubSpeakerCand();
      window.removeEventListener('online', handleListenerNetworkChange);
      navConn?.removeEventListener?.('change', handleListenerNetworkChange);
      window.clearInterval(statsInterval);
      cleanupListenerPeer();
    };
  }, [isSpeaker, roomCode, turnKey, myUid]);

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

  // Manual reset retry for listener
  const handleManualListenerRetry = () => {
    playClick();
    listenerReconnectRef.current = 0;
    listenerOfferIdRef.current = null;
    setListenerConnState('reconnecting');
    void publishWebRtcListenerJoin(roomCode, turnKey, myUid).catch(() => {});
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
      await sendOnlineRepeatRequest(roomCode, turnKey, myUid, myName, myRepeatCount + 1);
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
    <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-5 space-y-4 min-w-0">
      {/* Hidden receive-only audio output */}
      {!isSpeaker && <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />}

      {/* Mode Switcher Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0">
        <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 w-full sm:w-auto">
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
            className={`min-h-[40px] px-2.5 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors min-w-0 ${
              activeTab === 'VOICE'
                ? 'bg-[#3B82F6] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Radio className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Suara</span>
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
            className={`min-h-[40px] px-2.5 sm:px-3.5 rounded-lg text-[11px] sm:text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors min-w-0 ${
              activeTab === 'CHAT'
                ? 'bg-[#8B5CF6] text-white'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Chat ({clues.length})</span>
          </button>
        </div>

        <span className="text-[11px] text-slate-500 dark:text-slate-400 text-center sm:text-right break-words">
          {isSpeaker
            ? 'Hanya kamu yang bisa bicara/kirim petunjuk'
            : `Pendengar · ${currentSpeaker.name}`}
        </span>
      </div>

      {/* Prominent Repeat Request Banner */}
      {latestRepeatList.length > 0 && (
        <div
          role="status"
          className="rounded-xl bg-amber-500/12 border border-amber-500/40 p-3 flex items-start justify-between gap-2.5 animate-bayang-scale"
        >
          <div className="flex items-start gap-2 text-left min-w-0">
            <Repeat2 className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-800 dark:text-amber-200 space-y-0.5 min-w-0">
              <p className="font-semibold break-words">
                {latestRepeatList[0].requesterName} meminta pengulangan! (
                {latestRepeatList[0].count}/{MAX_REPEAT_REQUESTS})
              </p>
              <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80">
                {isSpeaker
                  ? `Ulangi petunjukmu sekarang untuk ${latestRepeatList[0].requesterName}.`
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
              className="text-xs font-semibold text-amber-700 dark:text-amber-300 underline shrink-0 min-h-[32px] px-1"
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
          <span className="break-words min-w-0">{commError}</span>
        </div>
      )}

      {/* ---------------- TAB 1: VOICE MODE (WEBRTC SPEAKER -> LISTENERS) ---------------- */}
      {activeTab === 'VOICE' && (
        <div className="space-y-3.5">
          {/* Honest notice when TURN relay is not yet configured on server */}
          {iceConfig && !iceConfig.turnConfigured && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 flex items-start gap-2 text-[11px] sm:text-xs text-amber-800 dark:text-amber-200">
              <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
              <p className="leading-relaxed break-words min-w-0">
                Server TURN belum dikonfigurasi pada environment. Koneksi pada Wi-Fi yang sama biasanya berhasil, namun beda jaringan (Wi-Fi ↔ data seluler) memerlukan server TURN agar suara stabil.
              </p>
            </div>
          )}

          {isSpeaker ? (
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-4 text-center space-y-3.5">
              <div className="flex flex-col items-center gap-2">
                <div
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center transition-all ${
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
                        : 'Suaramu Sedang Disiarkan'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {!micActive
                      ? 'Aktifkan mikrofon untuk berbicara ke semua pendengar.'
                      : `${connectedListenerCount} pendengar terhubung${diag.audioFlowing ? ' · audio mengalir' : ''}.`}
                  </p>
                </div>
              </div>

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
                </div>
              )}

              {!micActive ? (
                <button
                  type="button"
                  data-silent="true"
                  disabled={micStarting}
                  onClick={() => void handleStartSpeakerMic()}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-50 text-white font-semibold text-sm flex items-center justify-center gap-2"
                >
                  {micStarting ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Mic className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {micStarting ? 'Mengakses Mic...' : 'Mulai Bicara (Aktifkan Mic)'}
                  </span>
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-silent="true"
                    onClick={handleToggleSpeakerMute}
                    className={`min-h-[46px] px-2.5 rounded-xl font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 min-w-0 ${
                      micMuted
                        ? 'bg-amber-500 text-white hover:bg-amber-600'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-700'
                    }`}
                  >
                    {micMuted ? <Mic className="w-4 h-4 shrink-0" /> : <MicOff className="w-4 h-4 shrink-0" />}
                    <span className="truncate">{micMuted ? 'Nyalakan' : 'Bisukan'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      playClick();
                      stopSpeakerBroadcast(true);
                    }}
                    className="min-h-[46px] px-2.5 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 font-semibold text-xs sm:text-sm flex items-center justify-center min-w-0"
                  >
                    <span className="truncate">Matikan Mic</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-4 text-center space-y-3.5">
              <div className="flex flex-col items-center gap-2">
                <div
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl flex items-center justify-center ${
                    speakerActive && listenerConnState === 'connected'
                      ? 'bg-[#10B981]/15 text-[#10B981]'
                      : listenerConnState === 'reconnecting'
                        ? 'bg-amber-500/15 text-amber-500'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Headphones className="w-7 h-7" />
                </div>

                <div className="min-w-0 w-full">
                  <p className="text-sm font-bold text-slate-900 dark:text-white break-words">
                    {speakerActive
                      ? listenerConnState === 'connected'
                        ? diag.audioFlowing
                          ? `Mendengarkan ${currentSpeaker.name}`
                          : `Terhubung — menunggu audio ${currentSpeaker.name}`
                        : listenerConnState === 'reconnecting'
                          ? 'Menghubungkan ulang suara...'
                          : listenerConnState === 'error'
                            ? 'Koneksi suara lintas jaringan gagal'
                            : `Menghubungkan ke ${currentSpeaker.name}...`
                      : `Menunggu ${currentSpeaker.name} mengaktifkan mic`}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Mikrofonmu terkunci otomatis selama giliran ini.
                  </p>
                </div>
              </div>

              {audioBlocked && (
                <button
                  type="button"
                  onClick={handleEnableRemoteAudio}
                  className="w-full min-h-[46px] px-3 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-2"
                >
                  <Volume2 className="w-4 h-4 shrink-0" />
                  <span>Ketuk untuk Mengaktifkan Suara</span>
                </button>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  data-silent="true"
                  onClick={() => {
                    const next = !speakerDeafened;
                    playToggle(!next);
                    setSpeakerDeafened(next);
                  }}
                  className="min-h-[42px] px-3.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                >
                  {speakerDeafened ? (
                    <>
                      <VolumeX className="w-4 h-4 text-rose-500 shrink-0" />
                      <span>Speaker Mati</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-4 h-4 text-[#10B981] shrink-0" />
                      <span>Speaker Aktif</span>
                    </>
                  )}
                </button>

                {speakerActive && (listenerConnState === 'error' || listenerConnState === 'connecting') && (
                  <button
                    type="button"
                    onClick={handleManualListenerRetry}
                    className="min-h-[42px] px-3.5 rounded-xl bg-[#3B82F6]/12 text-[#3B82F6] dark:text-[#60A5FA] text-xs font-semibold flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                    <span>Hubungkan Ulang</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Collapsible Diagnostics Drawer (no sensitive credentials ever shown) */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 overflow-hidden">
            <button
              type="button"
              onClick={() => {
                playClick();
                setDiagOpen((v) => !v);
              }}
              className="w-full min-h-[40px] px-3.5 flex items-center justify-between gap-2 text-[11px] font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Activity className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  Diagnostik · {diag.candidateType !== 'unknown' ? diag.candidateType.toUpperCase() : diag.peerConnectionState}
                </span>
              </span>
              {diagOpen ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>
            {diagOpen && (
              <div className="px-3.5 py-3 bg-slate-50 dark:bg-[#0B0F17] border-t border-slate-200 dark:border-slate-800/80 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px] font-mono">
                <div className="min-w-0">
                  <span className="text-slate-400 block">TURN Server</span>
                  <span className={diag.turnConfigured ? 'text-[#10B981]' : 'text-amber-500'}>
                    {diag.turnConfigured ? `Aktif (${diag.turnMode === 'ephemeral_hmac' ? 'HMAC' : 'Env'})` : 'Belum diatur'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-slate-400 block">Candidate</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {diag.candidateType} / {diag.protocol}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-slate-400 block">ICE State</span>
                  <span className="text-slate-800 dark:text-slate-200">{diag.iceConnectionState}</span>
                </div>
                <div className="min-w-0">
                  <span className="text-slate-400 block">Gathering</span>
                  <span className="text-slate-800 dark:text-slate-200">{diag.iceGatheringState}</span>
                </div>
                <div className="min-w-0">
                  <span className="text-slate-400 block">Audio Data</span>
                  <span className={diag.audioFlowing ? 'text-[#10B981]' : 'text-slate-500'}>
                    {diag.audioFlowing ? `${Math.round(diag.bytesTransferred / 1024)} KB` : '0 KB'}
                  </span>
                </div>
                <div className="min-w-0">
                  <span className="text-slate-400 block">RTT / Retry</span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {diag.rttMs !== null ? `${diag.rttMs} ms` : '-'} · {diag.reconnectAttempts}/{MAX_RECONNECT_ATTEMPTS}
                  </span>
                </div>
                <div className="col-span-2 pt-1 border-t border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 break-words">
                  {diag.lastEvent}
                </div>
              </div>
            )}
          </div>

          {currentTurnClues.length > 0 && (
            <div className="rounded-xl bg-[#8B5CF6]/10 border border-[#8B5CF6]/30 px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-slate-200 break-words">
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
                    className={`flex items-start gap-2 ${isMine ? 'flex-row-reverse text-right' : ''}`}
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
                        {c.senderName} · R{c.round}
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
            <div className="flex items-center gap-2 min-w-0">
              <input
                type="text"
                value={clueInput}
                onChange={(e) => setClueInput(e.target.value.slice(0, 200))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSendClue();
                }}
                placeholder="Ketik petunjuk singkatmu..."
                className="flex-1 min-w-0 min-h-[46px] px-3 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#8B5CF6]"
              />
              <button
                type="button"
                disabled={sendingClue || !clueInput.trim()}
                onClick={() => void handleSendClue()}
                className="min-h-[46px] px-3.5 sm:px-4 rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-45 text-white text-sm font-semibold flex items-center gap-1.5 shrink-0"
              >
                <Send className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">Kirim</span>
              </button>
            </div>
          ) : (
            <div className="min-h-[44px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800/70 flex items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
              Hanya <strong className="mx-1 text-slate-700 dark:text-slate-200">{currentSpeaker.name}</strong> yang dapat mengirim petunjuk.
            </div>
          )}
        </div>
      )}

      {/* ---------------- REPEAT REQUEST BUTTON (LISTENERS ONLY — MAX 2X PER TURN) ---------------- */}
      {!isSpeaker && isMyAlive && (
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="text-xs text-slate-500 dark:text-slate-400 break-words">
            Kurang jelas mendengar petunjuk {currentSpeaker.name}?
          </div>
          <button
            type="button"
            data-silent="true"
            disabled={repeatsRemaining <= 0 || requestingRepeat}
            onClick={() => void handleRequestRepeat()}
            className={`w-full sm:w-auto min-h-[44px] px-3.5 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-colors shrink-0 ${
              repeatsRemaining > 0
                ? 'bg-amber-500 hover:bg-amber-600 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
            }`}
          >
            {requestingRepeat ? (
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            ) : (
              <Repeat2 className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">
              {repeatsRemaining > 0
                ? `Minta Ulang (Sisa: ${repeatsRemaining}/${MAX_REPEAT_REQUESTS})`
                : `Batas Habis (0/${MAX_REPEAT_REQUESTS})`}
            </span>
          </button>
        </div>
      )}

      {Object.keys(repeatRequests).length > 0 && (
        <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {Object.values(repeatRequests).map((r) => (
            <span
              key={r.requesterUid}
              className="px-2 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300"
            >
              {r.requesterName}: {r.count}/{MAX_REPEAT_REQUESTS}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
