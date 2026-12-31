"use client";
import { useEffect, useRef, useState } from 'react';

/** Controle rapido: mude para false quando quiser desligar a mensagem de 2027. */
export const SHOW_NEW_YEAR_2027 = true;

const STORAGE_KEY = 'happy-2027-views';
const MAX_VIEWS = 2; // aparece na 1a e na 2a entrada; na 3a em diante nao aparece mais

const COLORS = [
  '#facc15', // dourado
  '#fde047', // ouro claro
  '#ffffff', // branco brilho
  '#00D2AD', // verde-agua CentralGSM
  '#22c55e', // verde
  '#38bdf8', // azul ceu
  '#fb7185', // rosa coral
  '#f97316', // laranja
  '#c084fc', // lilas
];

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  color: string;
  trail: { x: number; y: number }[];
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  twinkle: boolean;
}

function FireworksCanvas({ launching }: { launching: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const launchingRef = useRef(launching);

  useEffect(() => {
    launchingRef.current = launching;
  }, [launching]);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0;
    let h = 0;
    let raf = 0;
    let launchTimer: ReturnType<typeof setTimeout>;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const rockets: Rocket[] = [];
    const sparks: Spark[] = [];

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const explode = (x: number, y: number, baseColor: string) => {
      const count = 55 + Math.floor(Math.random() * 35);
      const secondary = COLORS[Math.floor(Math.random() * COLORS.length)];
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
        const speed = 1.4 + Math.random() * 4.8;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 45 + Math.random() * 40,
          size: 1.4 + Math.random() * 2.2,
          color: Math.random() < 0.7 ? baseColor : secondary,
          twinkle: Math.random() < 0.35,
        });
      }
      // Miolo brilhante dourado/branco
      for (let i = 0; i < 12; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = Math.random() * 1.6;
        sparks.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 0,
          maxLife: 22 + Math.random() * 16,
          size: 1.8 + Math.random() * 1.8,
          color: '#ffffff',
          twinkle: true,
        });
      }
    };

    const launch = (instant = false) => {
      const x = w * (0.1 + Math.random() * 0.8);
      const targetY = h * (0.12 + Math.random() * 0.48);
      const color = COLORS[Math.floor(Math.random() * COLORS.length)];
      if (instant) {
        explode(x, targetY, color);
        return;
      }
      rockets.push({
        x,
        y: h + 10,
        vx: (Math.random() - 0.5) * 2.2,
        vy: -(8 + Math.random() * 4.5),
        targetY,
        color,
        trail: [],
      });
    };

    const scheduleLaunch = () => {
      if (!document.hidden && launchingRef.current) {
        launch(false);
        if (Math.random() < 0.45) {
          setTimeout(() => !document.hidden && launchingRef.current && launch(false), 180);
        }
      }
      launchTimer = setTimeout(scheduleLaunch, 420 + Math.random() * 520);
    };

    const tick = () => {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
      ctx.fillRect(0, 0, w, h);
      ctx.globalCompositeOperation = 'lighter';

      // Foguetes subindo
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i];
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 8) r.trail.shift();

        r.x += r.vx;
        r.y += r.vy;
        r.vy += 0.08;

        for (let t = 0; t < r.trail.length; t++) {
          const p = r.trail[t];
          const alpha = (t + 1) / r.trail.length;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 1.8 * alpha, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 244, 180, ${alpha * 0.7})`;
          ctx.fill();
        }

        ctx.beginPath();
        ctx.arc(r.x, r.y, 2.6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();

        if (r.y <= r.targetY || r.vy >= -0.5) {
          explode(r.x, r.y, r.color);
          rockets.splice(i, 1);
        }
      }

      // Faiscas das explosoes
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.life++;
        if (s.life >= s.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        s.vx *= 0.985;
        s.vy = s.vy * 0.985 + 0.055;
        s.x += s.vx;
        s.y += s.vy;

        const progress = s.life / s.maxLife;
        let alpha = 1 - progress;
        if (s.twinkle && Math.random() < 0.35) alpha *= 0.35;

        ctx.globalAlpha = Math.max(0, alpha);
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size * (1 - progress * 0.45), 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
      }

      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      raf = requestAnimationFrame(tick);
    };

    resize();
    // Explosoes imediatas para ja abrir com a tela cheia de fogos
    launch(true);
    setTimeout(() => launch(true), 160);
    setTimeout(() => launch(true), 360);
    setTimeout(() => launch(true), 580);
    scheduleLaunch();
    raf = requestAnimationFrame(tick);

    const onVisibility = () => {
      cancelAnimationFrame(raf);
      if (!document.hidden) raf = requestAnimationFrame(tick);
    };

    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(launchTimer);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 z-[94]" aria-hidden />;
}

export default function NewYear2027() {
  const [showCard, setShowCard] = useState(false);
  const [showFireworks, setShowFireworks] = useState(false);
  const [launching, setLaunching] = useState(true);
  const checkedRef = useRef(false);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!SHOW_NEW_YEAR_2027 || checkedRef.current) return;
    checkedRef.current = true;
    try {
      const views = Number(localStorage.getItem(STORAGE_KEY) || '0');
      if (Number.isFinite(views) && views < MAX_VIEWS) {
        localStorage.setItem(STORAGE_KEY, String(views + 1));
        setShowCard(true);
        setShowFireworks(true);
        setLaunching(true);
      }
    } catch {
      setShowCard(true);
      setShowFireworks(true);
      setLaunching(true);
    }

    return () => {
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    };
  }, []);

  const handleClose = () => {
    setShowCard(false);
    // Continua soltando fogos por mais ~6s e apaga suavemente ate ~8s
    if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    fadeTimerRef.current = setTimeout(() => setLaunching(false), 6000);
    stopTimerRef.current = setTimeout(() => setShowFireworks(false), 8200);
  };

  if (!showCard && !showFireworks) return null;

  return (
    <>
      {/* Fogos de artificio na tela inteira (nao bloqueiam cliques) */}
      {showFireworks && <FireworksCanvas launching={launching} />}

      {/* Fundo escuro + cartao de parabenizacao */}
      {showCard && (
        <div
          className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-[#020617]/75 backdrop-blur-[2px] animate-in fade-in duration-300"
          role="dialog"
          aria-modal="true"
          aria-label="Feliz 2027"
        >
          <div className="relative z-10 w-full max-w-lg rounded-3xl border border-[#facc15]/40 bg-[#0b1220]/90 backdrop-blur-md p-7 sm:p-9 text-center shadow-[0_25px_80px_rgba(0,0,0,0.75),0_0_50px_rgba(250,204,21,0.18)]">
            <button
              onClick={handleClose}
              className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white flex items-center justify-center text-lg font-bold transition-colors"
              aria-label="Fechar mensagem de Ano Novo"
              title="Fechar"
            >
              ×
            </button>

            <div className="inline-flex items-center gap-2 rounded-full border border-[#facc15]/30 bg-[#facc15]/10 px-4 py-1.5 text-[11px] font-black uppercase tracking-[0.2em] text-[#fde047] mb-4">
              <span>🎆</span> Feliz Ano Novo <span>✨</span>
            </div>

            <h2 className="text-4xl sm:text-6xl font-black italic uppercase tracking-tight bg-gradient-to-r from-[#fef08a] via-[#facc15] to-[#00D2AD] bg-clip-text text-transparent drop-shadow-[0_0_25px_rgba(250,204,21,0.35)]">
              Feliz 2027!
            </h2>

            <p className="mt-5 text-gray-100 text-sm sm:text-base leading-relaxed font-medium">
              Que <strong className="text-[#fde047]">Deus abençoe</strong> grandemente a vida de cada um de vocês,
              trazendo muita <strong className="text-white">saúde, paz, proteção e prosperidade</strong> neste novo ano!
            </p>

            <p className="mt-3 text-gray-300 text-xs sm:text-sm leading-relaxed">
              Que 2027 seja repleto de conquistas, grandes vitórias e muito sucesso.
              Obrigado por estar com a gente e pela confiança de sempre! 🥂
            </p>

            <p className="mt-5 text-[11px] sm:text-xs font-black uppercase tracking-[0.18em] text-gray-400">
              — Equipe <span className="text-[#00D2AD]">CentralGSM</span>
            </p>

            <button
              onClick={handleClose}
              className="mt-7 inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#facc15] via-[#fde047] to-[#facc15] hover:brightness-110 text-[#0f172a] font-black uppercase text-xs tracking-widest px-8 py-4 shadow-[0_10px_30px_rgba(250,204,21,0.35)] hover:scale-[1.03] active:scale-95 transition-all"
            >
              🎉 Continuar no site
            </button>
          </div>
        </div>
      )}
    </>
  );
}
