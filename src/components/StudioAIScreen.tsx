import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  Image as ImageIcon,
  Loader2,
  Music,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { playClick, playError } from '../utils/audio';

interface StudioAIScreenProps {
  customWallpaperUrl?: string | null;
  onApplyWallpaper: (url: string | null) => void;
  onBack: () => void;
}

const IMAGE_SIZES = ['1K', '2K', '4K'] as const;
const ASPECT_RATIOS = ['16:9', '9:16', '1:1', '4:3'] as const;

const IMAGE_PRESETS = [
  'Ruang pertemuan detektif modern minimalis dengan pencahayaan biru elektrik lembut, meja obsidian gelap, atmosfer misterius dan elegan',
  'Latar grafis abstrak kartu identitas tersembunyi di atas permukaan grafit gelap dengan aksen garis biru dan ungu halus',
  'Pemandangan malam kota Jakarta bergaya sinematik minimalis dengan pantulan cahaya lembut di kaca gedung',
];

const MUSIC_PRESETS = [
  'Musik latar instrumental noir suspense pelan dengan piano elektrik hangat, bass dalam, dan detak ritme halus untuk sesi diskusi permainan deduksi sosial',
  'Musik latar ambient elektronik misterius tanpa vokal untuk momen pemungutan suara yang menegangkan',
  'Musik latar lo-fi malam hari yang santai dan elegan untuk ruang tunggu permainan bersama teman',
];

export function StudioAIScreen({
  customWallpaperUrl,
  onApplyWallpaper,
  onBack,
}: StudioAIScreenProps) {
  const [tab, setTab] = useState<'image' | 'music'>('image');

  // Image generation state (gemini-nano-banana-3)
  const [imgPrompt, setImgPrompt] = useState(IMAGE_PRESETS[0]);
  const [imageSize, setImageSize] = useState<(typeof IMAGE_SIZES)[number]>('1K');
  const [aspectRatio, setAspectRatio] = useState<(typeof ASPECT_RATIOS)[number]>('16:9');
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [generatedImgUrl, setGeneratedImgUrl] = useState<string | null>(null);
  const [generatedMeta, setGeneratedMeta] = useState<string | null>(null);

  // Music generation state (lyria-4)
  const [musicPrompt, setMusicPrompt] = useState(MUSIC_PRESETS[0]);
  const [musicFormat, setMusicFormat] = useState<'mp3' | 'wav'>('mp3');
  const [musicLoading, setMusicLoading] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);
  const [musicBlobUrl, setMusicBlobUrl] = useState<string | null>(null);
  const [musicInteractionId, setMusicInteractionId] = useState<string | null>(null);
  const [musicMimeType, setMusicMimeType] = useState<string>('audio/mpeg');
  const prevBlobRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (prevBlobRef.current) {
        URL.revokeObjectURL(prevBlobRef.current);
      }
    };
  }, []);

  const handleGenerateImage = async () => {
    playClick();
    setImgError(null);
    if (imgPrompt.trim().length < 3) {
      setImgError('Masukkan deskripsi gambar minimal 3 karakter.');
      playError();
      return;
    }
    setImgLoading(true);
    try {
      const resp = await fetch('/api/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: imgPrompt.trim(),
          imageSize,
          aspectRatio,
        }),
      });
      const data = (await resp.json()) as {
        imageUrl?: string;
        imageSize?: string;
        aspectRatio?: string;
        error?: string;
      };
      if (!resp.ok || !data.imageUrl) {
        throw new Error(data.error || 'Gagal membuat gambar.');
      }
      setGeneratedImgUrl(data.imageUrl);
      setGeneratedMeta(`${data.imageSize || imageSize} · ${data.aspectRatio || aspectRatio} · gemini-nano-banana-3`);
    } catch (err) {
      setImgError(err instanceof Error ? err.message : 'Gagal membuat gambar.');
      playError();
    } finally {
      setImgLoading(false);
    }
  };

  const handleGenerateMusic = async () => {
    playClick();
    setMusicError(null);
    if (musicPrompt.trim().length < 3) {
      setMusicError('Masukkan deskripsi musik minimal 3 karakter.');
      playError();
      return;
    }
    setMusicLoading(true);
    try {
      const resp = await fetch('/api/generate-music', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: musicPrompt.trim(),
          format: musicFormat,
        }),
      });
      if (!resp.ok) {
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        throw new Error(errData.error || `Gagal membuat musik (HTTP ${resp.status}).`);
      }
      const blob = await resp.blob();
      if (prevBlobRef.current) {
        URL.revokeObjectURL(prevBlobRef.current);
      }
      const url = URL.createObjectURL(blob);
      prevBlobRef.current = url;
      setMusicBlobUrl(url);
      setMusicMimeType(blob.type || (musicFormat === 'wav' ? 'audio/wav' : 'audio/mpeg'));
      setMusicInteractionId(resp.headers.get('X-Interaction-Id'));
    } catch (err) {
      setMusicError(err instanceof Error ? err.message : 'Gagal membuat musik.');
      playError();
    } finally {
      setMusicLoading(false);
    }
  };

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
          <h1 className="font-display font-semibold text-base text-slate-900 dark:text-white truncate">
            Studio Tema &amp; Audio
          </h1>
          <div className="w-11" />
        </div>
      </header>

      <main className="max-w-4xl w-full mx-auto px-4 sm:px-6 py-6 pb-16 space-y-6">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-[#111827] border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              playClick();
              setTab('image');
            }}
            className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              tab === 'image'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ImageIcon className="w-4 h-4" />
            <span>Gambar &amp; Latar</span>
          </button>
          <button
            type="button"
            onClick={() => {
              playClick();
              setTab('music');
            }}
            className={`min-h-[44px] rounded-lg text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
              tab === 'music'
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Music className="w-4 h-4" />
            <span>Musik Latar</span>
          </button>
        </div>

        {tab === 'image' ? (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                Buat Latar &amp; Poster Permainan
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Didukung oleh model <span className="font-mono text-xs">gemini-nano-banana-3</span> dengan pilihan resolusi 1K, 2K, dan 4K.
              </p>
            </div>

            <div>
              <label
                htmlFor="img-prompt"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Deskripsi visual
              </label>
              <textarea
                id="img-prompt"
                rows={3}
                value={imgPrompt}
                onChange={(e) => setImgPrompt(e.target.value)}
                maxLength={800}
                className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {IMAGE_PRESETS.map((preset, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      playClick();
                      setImgPrompt(preset);
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    Preset {i + 1}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                  Resolusi Gambar
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {IMAGE_SIZES.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => {
                        playClick();
                        setImageSize(sz);
                      }}
                      className={`min-h-[44px] rounded-xl font-mono text-sm font-semibold border transition-colors ${
                        imageSize === sz
                          ? 'bg-[#3B82F6] border-[#3B82F6] text-white'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                  Rasio Aspek
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ASPECT_RATIOS.map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      onClick={() => {
                        playClick();
                        setAspectRatio(ar);
                      }}
                      className={`min-h-[44px] px-2 rounded-xl font-mono text-xs font-semibold border transition-colors ${
                        aspectRatio === ar
                          ? 'bg-[#8B5CF6] border-[#8B5CF6] text-white'
                          : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {ar}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {imgError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{imgError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={imgLoading}
              onClick={() => void handleGenerateImage()}
              className="w-full min-h-[50px] rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              {imgLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Membuat gambar {imageSize}...</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Buat Gambar ({imageSize})</span>
                </>
              )}
            </button>

            {generatedImgUrl && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <img
                  src={generatedImgUrl}
                  alt="Hasil gambar buatan"
                  referrerPolicy="no-referrer"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 max-h-[420px] object-contain bg-black/20"
                />
                {generatedMeta && (
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {generatedMeta}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      playClick();
                      onApplyWallpaper(generatedImgUrl);
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[#10B981] text-white text-sm font-semibold"
                  >
                    Terapkan sebagai Latar Menu
                  </button>
                  <a
                    href={generatedImgUrl}
                    download={`bayang-tema-${imageSize.toLowerCase()}.png`}
                    className="min-h-[44px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-sm font-medium inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Unduh</span>
                  </a>
                </div>
              </div>
            )}

            {customWallpaperUrl && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Latar kustom sedang aktif di menu utama.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onApplyWallpaper(null);
                  }}
                  className="min-h-[40px] px-3 rounded-lg bg-rose-500/10 text-rose-500 text-xs font-medium flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus Latar</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5">
            <div>
              <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                Buat Musik Latar Permainan
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Didukung oleh model <span className="font-mono text-xs">lyria-4</span> untuk musik instrumental berdurasi penuh (MP3 atau WAV).
              </p>
            </div>

            <div>
              <label
                htmlFor="music-prompt"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Suasana &amp; aransemen musik
              </label>
              <textarea
                id="music-prompt"
                rows={3}
                value={musicPrompt}
                onChange={(e) => setMusicPrompt(e.target.value)}
                maxLength={800}
                className="w-full p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B0F17] border border-slate-300 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#3B82F6]"
              />
              <div className="mt-2 flex flex-wrap gap-2">
                {MUSIC_PRESETS.map((preset, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      playClick();
                      setMusicPrompt(preset);
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    Suasana {i + 1}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2">
                Format Audio
              </span>
              <div className="grid grid-cols-2 gap-2 max-w-xs">
                {(['mp3', 'wav'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => {
                      playClick();
                      setMusicFormat(fmt);
                    }}
                    className={`min-h-[44px] rounded-xl font-mono text-sm font-semibold uppercase border transition-colors ${
                      musicFormat === fmt
                        ? 'bg-[#8B5CF6] border-[#8B5CF6] text-white'
                        : 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>
            </div>

            {musicError && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 flex items-start gap-2.5 text-sm text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{musicError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={musicLoading}
              onClick={() => void handleGenerateMusic()}
              className="w-full min-h-[50px] rounded-xl bg-[#8B5CF6] hover:bg-[#7C3AED] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2"
            >
              {musicLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Membuat komposisi musik...</span>
                </>
              ) : (
                <>
                  <Music className="w-4 h-4" />
                  <span>Buat Musik Latar</span>
                </>
              )}
            </button>

            {musicBlobUrl && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <audio controls loop src={musicBlobUrl} className="w-full" />
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {musicMimeType} · lyria-4{musicInteractionId ? ' · tersimpan' : ''}
                  </span>
                  <a
                    href={musicBlobUrl}
                    download={`bayang-bgm.${musicFormat}`}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center gap-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Unduh Audio</span>
                  </a>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
