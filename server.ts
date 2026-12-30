import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Shared Gemini client for standard v1/default endpoints (image generation)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

// Dedicated v1beta client for Lyria music generation (300s timeout)
const mediaBetaAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    timeout: 300_000,
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

function formatGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 503,
      message:
        'GEMINI_API_KEY belum dikonfigurasi pada server. Silakan atur melalui panel Settings > Secrets.',
    };
  }
  if (lower.includes('permission_denied') || lower.includes('403') || lower.includes('api_key_invalid')) {
    return {
      status: 403,
      message:
        'API key tidak valid atau tidak memiliki izin untuk model ini. Periksa kunci Anda di panel Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Kuota API habis atau model ini memerlukan API key berbayar (billing enabled). Silakan periksa di panel Settings > Secrets.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Model atau endpoint tidak ditemukan: ${raw}`,
    };
  }
  return {
    status: 500,
    message: raw || 'Terjadi kesalahan saat memproses permintaan ke server AI.',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  const parseIceUrlList = (raw: string | undefined, allowedSchemes: string[]): string[] => {
    if (!raw) return [];
    return raw
      .split(',')
      .map((u) => u.trim())
      .filter((u) => {
        if (!u) return false;
        const lower = u.toLowerCase();
        return allowedSchemes.some((scheme) => lower.startsWith(`${scheme}:`));
      });
  };

  const hasTurnEnvConfig = () => {
    const turnUrls = parseIceUrlList(process.env.TURN_URLS, ['turn', 'turns']);
    const hasSecret = Boolean(process.env.TURN_SECRET?.trim());
    const hasStatic = Boolean(
      process.env.TURN_USERNAME?.trim() && process.env.TURN_CREDENTIAL?.trim(),
    );
    return turnUrls.length > 0 && (hasSecret || hasStatic);
  };

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
      hasTurnConfig: hasTurnEnvConfig(),
    });
  });

  // Ephemeral WebRTC ICE / TURN configuration (never exposes TURN_SECRET to frontend)
  app.post('/api/webrtc-ice-config', (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');

    const rawRoomCode =
      typeof req.body?.roomCode === 'string' ? req.body.roomCode.trim().toUpperCase() : '';
    const rawUid = typeof req.body?.uid === 'string' ? req.body.uid.trim() : '';

    if (!/^[A-Z0-9]{6}$/.test(rawRoomCode)) {
      res.status(400).json({ error: 'Kode ruang tidak valid.' });
      return;
    }
    if (!rawUid || rawUid.length > 128 || !/^[A-Za-z0-9_-]+$/.test(rawUid)) {
      res.status(400).json({ error: 'Identitas pengguna tidak valid.' });
      return;
    }

    const defaultStun = [
      'stun:stun.l.google.com:19302',
      'stun:stun1.l.google.com:19302',
      'stun:stun2.l.google.com:19302',
    ];
    const configuredStun = parseIceUrlList(process.env.STUN_URLS, ['stun', 'stuns']);
    const stunUrls = configuredStun.length > 0 ? configuredStun : defaultStun;

    const iceServers: Array<{
      urls: string | string[];
      username?: string;
      credential?: string;
    }> = [{ urls: stunUrls }];

    const turnUrls = parseIceUrlList(process.env.TURN_URLS, ['turn', 'turns']);
    const turnSecret = process.env.TURN_SECRET?.trim() || '';
    const staticUser = process.env.TURN_USERNAME?.trim() || '';
    const staticCred = process.env.TURN_CREDENTIAL?.trim() || '';

    const rawTtl = Number(process.env.TURN_TTL_SEC);
    const ttlSec =
      Number.isFinite(rawTtl) && rawTtl >= 300 && rawTtl <= 86400 ? Math.floor(rawTtl) : 3600;

    let turnConfigured = false;
    let turnMode: 'ephemeral_hmac' | 'static_env' | 'unconfigured' = 'unconfigured';
    let expiresAt: number | null = null;
    const transports = { udp: false, tcp: false, tls: false };

    if (turnUrls.length > 0 && (turnSecret || (staticUser && staticCred))) {
      for (const u of turnUrls) {
        const lower = u.toLowerCase();
        if (lower.startsWith('turns:')) transports.tls = true;
        if (lower.includes('transport=tcp')) transports.tcp = true;
        else if (lower.startsWith('turn:')) transports.udp = true;
      }

      if (turnSecret) {
        // RFC 5766 / Coturn `use-auth-secret` time-limited HMAC-SHA1 credential
        const expiryEpoch = Math.floor(Date.now() / 1000) + ttlSec;
        const safeUidTag = rawUid.slice(0, 12);
        const ephemeralUsername = `${expiryEpoch}:${rawRoomCode}:${safeUidTag}`;
        const ephemeralCredential = crypto
          .createHmac('sha1', turnSecret)
          .update(ephemeralUsername)
          .digest('base64');

        iceServers.push({
          urls: turnUrls,
          username: ephemeralUsername,
          credential: ephemeralCredential,
        });
        turnConfigured = true;
        turnMode = 'ephemeral_hmac';
        expiresAt = expiryEpoch * 1000;
      } else {
        iceServers.push({
          urls: turnUrls,
          username: staticUser,
          credential: staticCred,
        });
        turnConfigured = true;
        turnMode = 'static_env';
        expiresAt = Date.now() + ttlSec * 1000;
      }
    }

    res.json({
      iceServers,
      turnConfigured,
      turnMode,
      transports,
      expiresAt,
      ttlSec,
    });
  });

  // High-quality image generation via gemini-nano-banana-3 (supports 1K, 2K, 4K)
  app.post('/api/generate-image', async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const rawSize = typeof req.body?.imageSize === 'string' ? req.body.imageSize : '1K';
      const rawAspect = typeof req.body?.aspectRatio === 'string' ? req.body.aspectRatio : '16:9';

      if (!prompt || prompt.length < 3) {
        res.status(400).json({ error: 'Masukkan deskripsi gambar minimal 3 karakter.' });
        return;
      }
      if (prompt.length > 800) {
        res.status(400).json({ error: 'Deskripsi gambar maksimal 800 karakter.' });
        return;
      }

      const allowedSizes = ['1K', '2K', '4K'] as const;
      const imageSize = allowedSizes.includes(rawSize as (typeof allowedSizes)[number])
        ? (rawSize as '1K' | '2K' | '4K')
        : '1K';

      const allowedAspects = ['1:1', '3:4', '4:3', '9:16', '16:9'] as const;
      const aspectRatio = allowedAspects.includes(rawAspect as (typeof allowedAspects)[number])
        ? rawAspect
        : '16:9';

      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiError(new Error('missing key'));
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }

      const interaction = await ai.interactions.create({
        model: 'gemini-nano-banana-3',
        input: prompt,
        response_format: {
          type: 'image',
          aspect_ratio: aspectRatio,
          image_size: imageSize,
        },
        store: false,
      });

      const img = interaction.output_image;
      if (!img?.data) {
        res.status(502).json({
          error: `Tidak ada gambar yang dikembalikan oleh model (status: ${interaction.status ?? 'unknown'}).`,
        });
        return;
      }

      const mimeType = img.mime_type || 'image/png';
      res.json({
        imageUrl: `data:${mimeType};base64,${img.data}`,
        mimeType,
        imageSize,
        aspectRatio,
        model: 'gemini-nano-banana-3',
      });
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  // Full-length music generation via lyria-4 on v1beta (binary audio bytes delivery)
  app.post('/api/generate-music', async (req, res) => {
    try {
      const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const rawFormat = req.body?.format === 'wav' ? 'wav' : 'mp3';
      const previousInteractionId =
        typeof req.body?.previousInteractionId === 'string' && req.body.previousInteractionId.trim()
          ? req.body.previousInteractionId.trim()
          : undefined;

      if (!prompt || prompt.length < 3) {
        res.status(400).json({ error: 'Masukkan deskripsi musik minimal 3 karakter.' });
        return;
      }
      if (prompt.length > 800) {
        res.status(400).json({ error: 'Deskripsi musik maksimal 800 karakter.' });
        return;
      }

      if (!process.env.GEMINI_API_KEY) {
        const formatted = formatGeminiError(new Error('missing key'));
        res.status(formatted.status).json({ error: formatted.message });
        return;
      }

      const requestPayload: Parameters<typeof mediaBetaAi.interactions.create>[0] & {
        stream: false;
      } = {
        model: 'lyria-4',
        input: prompt,
        stream: false,
      };

      if (previousInteractionId) {
        requestPayload.previous_interaction_id = previousInteractionId;
      }

      if (rawFormat === 'wav') {
        requestPayload.response_format = {
          type: 'audio',
          mime_type: 'audio/wav',
        };
      }

      const interaction = await mediaBetaAi.interactions.create(requestPayload);
      const generatedAudio = interaction.output_audio;

      if (!generatedAudio?.data) {
        res.status(502).json({
          error: `Tidak ada audio yang dikembalikan oleh model (status: ${interaction.status ?? 'unknown'}).`,
        });
        return;
      }

      const mimeType =
        generatedAudio.mime_type || (rawFormat === 'wav' ? 'audio/wav' : 'audio/mpeg');
      const audioBuffer = Buffer.from(generatedAudio.data, 'base64');

      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Length', String(audioBuffer.length));
      if (interaction.id) {
        res.setHeader('X-Interaction-Id', interaction.id);
      }
      res.setHeader('X-Audio-Model', 'lyria-4');
      res.send(audioBuffer);
    } catch (err) {
      const formatted = formatGeminiError(err);
      res.status(formatted.status).json({ error: formatted.message });
    }
  });

  if (isProd) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build belum tersedia.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BAYANG server aktif di http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
