import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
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

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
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
