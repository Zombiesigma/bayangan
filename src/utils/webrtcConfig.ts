export interface WebRtcIceConfigResponse {
  iceServers: RTCIceServer[];
  turnConfigured: boolean;
  turnMode: 'ephemeral_hmac' | 'static_env' | 'unconfigured';
  transports: { udp: boolean; tcp: boolean; tls: boolean };
  expiresAt: number | null;
  ttlSec: number;
}

export interface SelectedCandidateStats {
  candidateType: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';
  remoteCandidateType: 'host' | 'srflx' | 'prflx' | 'relay' | 'unknown';
  protocol: string;
  currentRoundTripTimeMs: number | null;
  bytesSent: number;
  bytesReceived: number;
  packetsLost: number;
  audioFlowing: boolean;
}

const FALLBACK_STUN_SERVERS: RTCIceServer[] = [
  {
    urls: [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun2.l.google.com:19302',
    ],
  },
];

let cachedConfig: { key: string; data: WebRtcIceConfigResponse } | null = null;

/**
 * Fetches time-limited ICE/TURN configuration from backend `/api/webrtc-ice-config`.
 * Caches until 5 minutes before credential expiry to avoid unnecessary requests.
 */
export async function fetchWebRtcIceConfig(
  roomCode: string,
  uid: string,
  forceRefresh = false,
): Promise<WebRtcIceConfigResponse> {
  const cacheKey = `${roomCode}_${uid}`;
  const now = Date.now();

  if (
    !forceRefresh &&
    cachedConfig &&
    cachedConfig.key === cacheKey &&
    (!cachedConfig.data.expiresAt || cachedConfig.data.expiresAt - now > 5 * 60 * 1000)
  ) {
    return cachedConfig.data;
  }

  try {
    const res = await fetch('/api/webrtc-ice-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ roomCode, uid }),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = (await res.json()) as WebRtcIceConfigResponse;
    if (!Array.isArray(data.iceServers) || data.iceServers.length === 0) {
      throw new Error('Empty ICE server list');
    }

    cachedConfig = { key: cacheKey, data };
    return data;
  } catch {
    return {
      iceServers: FALLBACK_STUN_SERVERS,
      turnConfigured: false,
      turnMode: 'unconfigured',
      transports: { udp: false, tcp: false, tls: false },
      expiresAt: null,
      ttlSec: 0,
    };
  }
}

export function buildRtcConfiguration(
  iceServers: RTCIceServer[],
  relayOnly = false,
): RTCConfiguration {
  return {
    iceServers,
    iceTransportPolicy: relayOnly ? 'relay' : 'all',
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
    iceCandidatePoolSize: 4,
  };
}

/**
 * Reads safe, non-sensitive WebRTC connection diagnostics from `pc.getStats()`.
 * Never exposes credentials, SDP secrets, or full remote IP addresses.
 */
export async function readPeerDiagnostics(
  pc: RTCPeerConnection,
  direction: 'send' | 'receive',
): Promise<SelectedCandidateStats> {
  const result: SelectedCandidateStats = {
    candidateType: 'unknown',
    remoteCandidateType: 'unknown',
    protocol: '-',
    currentRoundTripTimeMs: null,
    bytesSent: 0,
    bytesReceived: 0,
    packetsLost: 0,
    audioFlowing: false,
  };

  try {
    const stats = await pc.getStats();
    let activePair: {
      localCandidateId?: string;
      remoteCandidateId?: string;
      currentRoundTripTime?: number;
    } | null = null;
    const localCandidates = new Map<string, { candidateType?: string; protocol?: string }>();
    const remoteCandidates = new Map<string, { candidateType?: string }>();

    stats.forEach((report) => {
      if (report.type === 'local-candidate') {
        localCandidates.set(report.id, {
          candidateType: report.candidateType,
          protocol: report.protocol,
        });
      } else if (report.type === 'remote-candidate') {
        remoteCandidates.set(report.id, {
          candidateType: report.candidateType,
        });
      } else if (report.type === 'candidate-pair') {
        const pair = report as {
          state?: string;
          nominated?: boolean;
          localCandidateId?: string;
          remoteCandidateId?: string;
          currentRoundTripTime?: number;
        };
        if (pair.nominated && pair.state === 'succeeded') {
          activePair = pair;
        } else if (!activePair && pair.state === 'succeeded') {
          activePair = pair;
        }
      } else if (report.type === 'transport') {
        const transport = report as { selectedCandidatePairId?: string };
        if (transport.selectedCandidatePairId) {
          const selected = stats.get(transport.selectedCandidatePairId) as
            | {
                localCandidateId?: string;
                remoteCandidateId?: string;
                currentRoundTripTime?: number;
              }
            | undefined;
          if (selected) activePair = selected;
        }
      } else if (report.type === 'outbound-rtp' && report.kind === 'audio') {
        result.bytesSent += Number((report as { bytesSent?: number }).bytesSent || 0);
      } else if (report.type === 'inbound-rtp' && report.kind === 'audio') {
        result.bytesReceived += Number((report as { bytesReceived?: number }).bytesReceived || 0);
        result.packetsLost += Number((report as { packetsLost?: number }).packetsLost || 0);
      }
    });

    if (activePair) {
      const pair = activePair as {
        localCandidateId?: string;
        remoteCandidateId?: string;
        currentRoundTripTime?: number;
      };
      const local = pair.localCandidateId ? localCandidates.get(pair.localCandidateId) : undefined;
      const remote = pair.remoteCandidateId
        ? remoteCandidates.get(pair.remoteCandidateId)
        : undefined;

      const normalizeType = (t?: string): SelectedCandidateStats['candidateType'] => {
        if (t === 'host' || t === 'srflx' || t === 'prflx' || t === 'relay') return t;
        return 'unknown';
      };

      result.candidateType = normalizeType(local?.candidateType);
      result.remoteCandidateType = normalizeType(remote?.candidateType);
      result.protocol = local?.protocol ? local.protocol.toUpperCase() : '-';
      if (typeof pair.currentRoundTripTime === 'number') {
        result.currentRoundTripTimeMs = Math.round(pair.currentRoundTripTime * 1000);
      }
    }

    result.audioFlowing =
      direction === 'send' ? result.bytesSent > 0 : result.bytesReceived > 0;
  } catch {
    // Ignore transient stats failures
  }

  return result;
}
