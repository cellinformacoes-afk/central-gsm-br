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

/** Faixa de boas festas — fica dentro do menu fixo, acompanha a rolagem e nao fecha. */
export function ChristmasBanner() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(isChristmasSeason()), []);
  if (!mounted) return null;

  return (
    <div className="w-full border-t border-white/10 bg-gradient-to-r from-[#7f1d1d] via-[#14532d] to-[#7f1d1d] xmas-banner">
      <div className="max-w-7xl mx-auto px-3 py-2.5 md:py-3 flex flex-col md:flex-row items-center justify-center gap-x-4 gap-y-0.5 text-center leading-tight">
        <span className="text-white font-black uppercase italic tracking-tight text-[13px] md:text-lg drop-shadow">
          <span className="inline-block xmas-sway">🎄</span> Feliz Natal e um Próspero Ano Novo! <span className="inline-block xmas-sway">🎁</span>
        </span>
        <span className="text-white/90 text-[11px] md:text-sm font-bold">
          ❄️ Obrigado por estar com a gente em 2026 — Equipe <span className="text-[#00D2AD]">CentralGSM</span> ❄️
        </span>
      </div>
    </div>
  );
}

/**
 * Papai Noel com o treno e as renas atravessando a tela.
 * Aparece a cada ~30 segundos, numa altura aleatoria, indo pra esquerda ou direita.
 */
function SantaSleigh() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const wrap = wrapRef.current;
    const inner = innerRef.current;
    if (!wrap || !inner) return;

    let anim: Animation | null = null;
    let timer: ReturnType<typeof setTimeout>;
    // Direcao alterna a cada passada (e continua alternando mesmo recarregando a pagina)
    let goRight = sessionStorage.getItem('xmas-santa-dir') !== 'right';
    let lastY = -1;

    // Altura aleatoria (12% a 78% da tela), longe da altura usada na passada anterior
    const pickY = (vh: number, avoid: number) => {
      let y = 0;
      for (let i = 0; i < 10; i++) {
        y = 0.12 + Math.random() * 0.66;
        if (avoid < 0 || Math.abs(y - avoid) > 0.2) break;
      }
      return y;
    };

    const fly = () => {
      if (!document.hidden) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        wrap.style.display = 'block';
        const width = wrap.offsetWidth || 260;

        // Entra numa altura e sai em outra (atravessa a tela na diagonal)
        const startFrac = pickY(vh, lastY);
        const endFrac = pickY(vh, startFrac);
        lastY = startFrac;
        const y1 = Math.round(vh * startFrac);
        const y2 = Math.round(vh * endFrac);
        const arc = Math.round((Math.random() * 2 - 1) * vh * 0.12); // curva pra cima ou pra baixo
        const midY = Math.round((y1 + y2) / 2 + arc);

        const from = goRight ? -width - 40 : vw + 40;
        const to = goRight ? vw + 40 : -width - 40;
        const midX = (from + to) / 2;

        // Inclina o treno conforme sobe/desce
        const angle = (dy: number) => {
          const a = (Math.atan(dy / (Math.abs(to - from) / 2)) * 180) / Math.PI;
          const c = Math.max(-15, Math.min(15, a));
          return goRight ? c : -c;
        };
        const r1 = angle(midY - y1);
        const r2 = angle(y2 - midY);

        // Emojis de rena olham pra esquerda; espelha quando vai pra direita
        inner.style.transform = goRight ? 'scaleX(-1)' : 'none';
        const duration = Math.round(Math.max(7000, Math.min(12000, vw * 9)) * (0.85 + Math.random() * 0.3));

        anim?.cancel();
        anim = wrap.animate(
          [
            { transform: `translate(${from}px, ${y1}px) rotate(${r1}deg)` },
            { transform: `translate(${midX}px, ${midY}px) rotate(${(r1 + r2) / 2}deg)`, offset: 0.5 },
            { transform: `translate(${to}px, ${y2}px) rotate(${r2}deg)` },
          ],
          { duration, easing: 'linear', fill: 'forwards' }
        );
        anim.onfinish = () => { wrap.style.display = 'none'; };

        sessionStorage.setItem('xmas-santa-dir', goRight ? 'right' : 'left');
        goRight = !goRight;
      }
      timer = setTimeout(fly, 30000);
    };

    // Primeira passada logo depois de abrir o site
    timer = setTimeout(fly, 6000);
    return () => { clearTimeout(timer); anim?.cancel(); };
  }, []);

  return (
    <div
      ref={wrapRef}
      className="pointer-events-none fixed top-0 left-0 z-[44] select-none"
      style={{ display: 'none' }}
      aria-hidden
    >
      <div ref={innerRef}>
        <div className="xmas-sleigh-bob flex items-end gap-1 text-3xl md:text-5xl drop-shadow-[0_4px_10px_rgba(0,0,0,0.5)]">
          <span className="xmas-deer">🦌</span>
          <span className="xmas-deer" style={{ animationDelay: '0.15s' }}>🦌</span>
          <span className="xmas-deer" style={{ animationDelay: '0.3s' }}>🦌</span>
          <span className="relative ml-1">
            🛷
            <span className="absolute -top-[0.55em] left-[0.2em] text-[0.8em]">🎅</span>
          </span>
          <span className="text-xl md:text-3xl self-center opacity-80 xmas-sparkle">✨</span>
        </div>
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

  useEffect(() => {
    if (isChristmasSeason()) setActive(true);
  }, []);

  if (!active) return null;

  return (
    <>
      <Snowfall />
      <SantaSleigh />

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
