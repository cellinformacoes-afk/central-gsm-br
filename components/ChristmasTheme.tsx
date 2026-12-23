"use client";
import { useEffect, useRef, useState } from 'react';

/**
 * Tema de Natal: neve caindo, pisca-pisca no topo, faixa de boas festas e
 * arvorezinha no canto. Liga sozinho de 1/dez ate 6/jan (Dia de Reis).
 */
export function isChristmasSeason(d = new Date()) {
  const m = d.getMonth(); // 0 = jan, 11 = dez
  const day = d.getDate();
  return m === 11 || (m === 0 && day <= 6);
}

const LIGHT_COLORS = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#f97316', '#ec4899'];

export function ChristmasLights() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(isChristmasSeason()), []);
  if (!mounted) return null;

  return (
    <div className="xmas-lights pointer-events-none absolute left-0 right-0 -bottom-[14px] h-[18px] overflow-hidden z-[60]" aria-hidden>
      <svg className="absolute top-0 left-0 w-full h-[8px]" preserveAspectRatio="none" viewBox="0 0 100 8">
        <path d="M0 1 Q 2.5 7 5 1 T 10 1 T 15 1 T 20 1 T 25 1 T 30 1 T 35 1 T 40 1 T 45 1 T 50 1 T 55 1 T 60 1 T 65 1 T 70 1 T 75 1 T 80 1 T 85 1 T 90 1 T 95 1 T 100 1" fill="none" stroke="#1f2937" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-around w-full">
        {Array.from({ length: 40 }).map((_, i) => (
          <span
            key={i}
            className={`xmas-bulb ${i >= 20 ? 'hidden md:block' : ''}`}
            style={{
              ['--c' as any]: LIGHT_COLORS[i % LIGHT_COLORS.length],
              animationDelay: `${(i % 6) * 0.35}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Snowfall() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0, h = 0, raf = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    type Flake = { x: number; y: number; r: number; vy: number; vx: number; phase: number; o: number };
    let flakes: Flake[] = [];

    const makeFlake = (randomY: boolean): Flake => ({
      x: Math.random() * w,
      y: randomY ? Math.random() * h : -10,
      r: 0.8 + Math.random() * 2.6,
      vy: 0.35 + Math.random() * 1.1,
      vx: -0.3 + Math.random() * 0.6,
      phase: Math.random() * Math.PI * 2,
      o: 0.35 + Math.random() * 0.6,
    });

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = Math.round(Math.min(140, (w * h) / 11000));
      while (flakes.length < target) flakes.push(makeFlake(true));
      flakes.length = target;
    };

    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.phase += 0.01;
        f.y += f.vy;
        f.x += f.vx + Math.sin(f.phase) * 0.4;
        if (f.y > h + 10) Object.assign(f, makeFlake(false));
        if (f.x > w + 10) f.x = -10;
        if (f.x < -10) f.x = w + 10;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255,255,255,${f.o})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };

    resize();
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-[45]" aria-hidden />;
}

export default function ChristmasTheme() {
  const [active, setActive] = useState(false);
  const [showBanner, setShowBanner] = useState(false);

  useEffect(() => {
    if (!isChristmasSeason()) return;
    setActive(true);
    const year = new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear();
    setShowBanner(localStorage.getItem('xmas-banner-closed') !== String(year));
  }, []);

  if (!active) return null;

  const closeBanner = () => {
    const year = new Date().getMonth() === 0 ? new Date().getFullYear() - 1 : new Date().getFullYear();
    localStorage.setItem('xmas-banner-closed', String(year));
    setShowBanner(false);
  };

  return (
    <>
      <Snowfall />

      {showBanner && (
        <div className="relative z-10 w-full overflow-hidden border-b border-white/10 bg-gradient-to-r from-[#7f1d1d] via-[#14532d] to-[#7f1d1d] xmas-banner">
          <div className="max-w-7xl mx-auto px-10 pt-5 pb-3 text-center">
            <p className="text-white font-black uppercase italic tracking-tight text-sm md:text-lg drop-shadow">
              <span className="inline-block xmas-sway">🎄</span> Feliz Natal e um Próspero Ano Novo! <span className="inline-block xmas-sway">🎁</span>
            </p>
            <p className="text-white/80 text-[10px] md:text-xs font-bold mt-0.5">
              ❄️ Obrigado por estar com a gente em 2026 — Equipe <span className="text-[#00D2AD]">Jackson &amp; Israel GSM</span> ❄️
            </p>
          </div>
          <button
            onClick={closeBanner}
            className="absolute top-1/2 -translate-y-1/2 right-3 w-7 h-7 rounded-full bg-black/30 hover:bg-black/50 text-white/80 hover:text-white text-sm font-bold flex items-center justify-center transition-colors"
            aria-label="Fechar mensagem de Natal"
            title="Fechar"
          >
            ×
          </button>
        </div>
      )}

      {/* Arvorezinha no canto inferior esquerdo (WhatsApp fica na direita) */}
      <div className="pointer-events-none fixed left-3 bottom-4 z-40 hidden sm:block select-none" aria-hidden>
        <div className="relative text-5xl xmas-sway drop-shadow-[0_0_18px_rgba(34,197,94,0.45)]">
          🎄
          <span className="absolute -top-2 left-1/2 -translate-x-1/2 text-base xmas-star">⭐</span>
        </div>
      </div>
    </>
  );
}
