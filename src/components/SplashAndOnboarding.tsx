import { useEffect, useState } from 'react';
import { ArrowRight, EyeOff, Search, Users } from 'lucide-react';
import { BayangLogo } from './Logo';
import { playClick } from '../utils/audio';

export function SplashScreen({ onFinish }: { onFinish: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onFinish, 2000);
    return () => window.clearTimeout(t);
  }, [onFinish]);

  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 py-10 relative">
      <div className="animate-bayang-scale flex flex-col items-center text-center max-w-md">
        <BayangLogo size={68} showWordmark={false} />
        <h1 className="mt-6 font-display text-4xl sm:text-5xl font-bold tracking-[0.18em] text-slate-900 dark:text-white">
          BAYANG
        </h1>
        <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-400">
          Permainan deduksi sosial untuk 3–20 pemain
        </p>

        <div className="mt-8 w-44 h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
          <div className="h-full w-full bg-gradient-to-r from-[#3B82F6] to-[#8B5CF6] animate-bayang-loading" />
        </div>

        <button
          type="button"
          onClick={() => {
            playClick();
            onFinish();
          }}
          className="mt-8 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors min-h-[44px] px-4 whitespace-nowrap"
        >
          Lewati
        </button>
      </div>
    </div>
  );
}

const SLIDES = [
  {
    icon: Users,
    step: '01',
    title: 'Kumpulkan teman-temanmu',
    body: 'Mainkan bersama 3 hingga 20 pemain dalam satu ruangan menggunakan satu ponsel secara bergantian, atau sambungkan setiap ponsel lewat kode ruang.',
  },
  {
    icon: EyeOff,
    step: '02',
    title: 'Temukan identitas rahasiamu',
    body: 'Setiap Warga menerima kata rahasia yang sama. Undercover mendapat kata berbeda yang mirip, sedangkan Mr. White tidak mendapat kata apa pun.',
  },
  {
    icon: Search,
    step: '03',
    title: 'Cari penyamar sebelum terlambat',
    body: 'Berikan petunjuk singkat satu per satu, amati siapa yang mencurigakan, lalu lakukan pemungutan suara untuk mengeliminasi penyamar.',
  },
];

export function OnboardingScreen({ onComplete }: { onComplete: () => void }) {
  const [index, setIndex] = useState(0);
  const slide = SLIDES[index];
  const Icon = slide.icon;
  const isLast = index === SLIDES.length - 1;

  return (
    <div className="min-h-[100dvh] w-full flex flex-col justify-between px-6 py-8 max-w-2xl mx-auto">
      <div className="flex items-center justify-between pt-safe">
        <BayangLogo size={32} wordmarkClassName="text-base" />
        <button
          type="button"
          onClick={() => {
            playClick();
            onComplete();
          }}
          className="text-sm font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white min-h-[44px] px-3 whitespace-nowrap transition-colors"
        >
          Lewati
        </button>
      </div>

      <div
        key={slide.step}
        className="animate-bayang-enter my-auto py-12 flex flex-col items-center text-center"
      >
        <div className="h-20 w-20 rounded-2xl bg-[#3B82F6]/12 border border-[#3B82F6]/30 flex items-center justify-center text-[#3B82F6] dark:text-[#60A5FA]">
          <Icon className="w-9 h-9" strokeWidth={1.75} />
        </div>
        <p className="mt-8 text-xs font-mono tracking-widest text-slate-500 dark:text-slate-400 tabular-nums">
          {slide.step} / 0{SLIDES.length}
        </p>
        <h2 className="mt-3 font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white text-balance max-w-md">
          {slide.title}
        </h2>
        <p className="mt-4 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-md">
          {slide.body}
        </p>
      </div>

      <div className="pb-safe flex flex-col items-center gap-6">
        <div className="flex items-center gap-2">
          {SLIDES.map((s, i) => (
            <button
              key={s.step}
              type="button"
              aria-label={`Slide ${i + 1}`}
              onClick={() => {
                playClick();
                setIndex(i);
              }}
              className={`h-2 rounded-full transition-all ${
                i === index
                  ? 'w-8 bg-[#3B82F6]'
                  : 'w-2 bg-slate-300 dark:bg-slate-700 hover:bg-slate-400'
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => {
            playClick();
            if (isLast) onComplete();
            else setIndex((prev) => prev + 1);
          }}
          className="w-full sm:w-auto sm:min-w-[220px] min-h-[50px] px-8 rounded-xl bg-[#3B82F6] hover:bg-[#2563EB] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors active:scale-[0.99] whitespace-nowrap"
        >
          <span>{isLast ? 'Mulai Bermain' : 'Selanjutnya'}</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
