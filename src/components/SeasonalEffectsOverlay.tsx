import { useEffect, useRef } from 'react';
import type { SeasonalEventId } from '../utils/seasonalEvents';

interface SeasonalEffectsOverlayProps {
  eventId: SeasonalEventId;
  enabled: boolean;
}

interface Particle {
  x: number;
  y: number;
  size: number;
  vy: number;
  vx: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  alpha: number;
  rot: number;
  vRot: number;
  color: string;
  shape: 'circle' | 'petal' | 'confetti' | 'spark';
}

interface EffectConfig {
  desktopCount: number;
  mobileCount: number;
  direction: 'down' | 'up';
  colors: string[];
  shape: Particle['shape'];
  speedMin: number;
  speedMax: number;
  sizeMin: number;
  sizeMax: number;
}

export const SEASONAL_EFFECT_CONFIGS: Record<Exclude<SeasonalEventId, 'default'>, EffectConfig> = {
  christmas: {
    desktopCount: 72,
    mobileCount: 34,
    direction: 'down',
    colors: ['rgba(255,255,255,0.95)', 'rgba(224,242,254,0.88)', 'rgba(241,245,249,0.75)'],
    shape: 'circle',
    speedMin: 0.65,
    speedMax: 2.1,
    sizeMin: 1.8,
    sizeMax: 5.2,
  },
  halloween: {
    desktopCount: 44,
    mobileCount: 22,
    direction: 'up',
    colors: ['rgba(249,115,22,0.85)', 'rgba(251,146,60,0.75)', 'rgba(168,85,247,0.75)'],
    shape: 'spark',
    speedMin: 0.45,
    speedMax: 1.4,
    sizeMin: 2.0,
    sizeMax: 4.5,
  },
  chinese_new_year: {
    desktopCount: 48,
    mobileCount: 24,
    direction: 'up',
    colors: ['rgba(251,191,36,0.9)', 'rgba(239,68,68,0.82)', 'rgba(254,240,138,0.8)'],
    shape: 'spark',
    speedMin: 0.5,
    speedMax: 1.5,
    sizeMin: 2.0,
    sizeMax: 4.8,
  },
  khmer_new_year: {
    desktopCount: 42,
    mobileCount: 20,
    direction: 'down',
    colors: ['rgba(251,191,36,0.85)', 'rgba(253,224,71,0.78)', 'rgba(251,146,60,0.72)'],
    shape: 'petal',
    speedMin: 0.55,
    speedMax: 1.45,
    sizeMin: 3.4,
    sizeMax: 6.4,
  },
  black_friday: {
    desktopCount: 46,
    mobileCount: 22,
    direction: 'down',
    colors: ['rgba(251,191,36,0.9)', 'rgba(220,38,38,0.82)', 'rgba(244,244,245,0.75)'],
    shape: 'confetti',
    speedMin: 0.9,
    speedMax: 2.3,
    sizeMin: 3.5,
    sizeMax: 6.5,
  },
  summer_sale: {
    desktopCount: 28,
    mobileCount: 15,
    direction: 'up',
    colors: ['rgba(244,114,182,0.55)', 'rgba(56,189,248,0.5)', 'rgba(251,146,60,0.5)'],
    shape: 'circle',
    speedMin: 0.35,
    speedMax: 0.95,
    sizeMin: 4.5,
    sizeMax: 11.0,
  },
  new_year: {
    desktopCount: 54,
    mobileCount: 26,
    direction: 'down',
    colors: ['rgba(251,191,36,0.92)', 'rgba(226,232,240,0.88)', 'rgba(96,165,250,0.85)'],
    shape: 'confetti',
    speedMin: 0.85,
    speedMax: 2.2,
    sizeMin: 3.0,
    sizeMax: 6.2,
  },
};

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function createParticle(width: number, height: number, cfg: EffectConfig, randomizeY: boolean): Particle {
  const dir = cfg.direction === 'up' ? -1 : 1;
  return {
    x: Math.random() * width,
    y: randomizeY ? Math.random() * height : cfg.direction === 'up' ? height + 16 : -16,
    size: randomRange(cfg.sizeMin, cfg.sizeMax),
    vy: dir * randomRange(cfg.speedMin, cfg.speedMax),
    vx: randomRange(-0.25, 0.25),
    swayAmp: randomRange(0.25, 0.9),
    swayFreq: randomRange(0.008, 0.022),
    phase: Math.random() * Math.PI * 2,
    alpha: randomRange(0.45, 0.95),
    rot: Math.random() * Math.PI * 2,
    vRot: randomRange(-0.04, 0.04),
    color: cfg.colors[Math.floor(Math.random() * cfg.colors.length)],
    shape: cfg.shape,
  };
}

/**
 * Full-viewport pointer-events-none seasonal particle overlay (snow drop for
 * Christmas, glowing embers for Halloween, golden lotus petals for Khmer NY,
 * lantern sparks for Lunar NY, confetti for Black Friday / New Year).
 */
export function SeasonalEffectsOverlay({ eventId, enabled }: SeasonalEffectsOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled || eventId === 'default') return;
    if (typeof window === 'undefined') return;

    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cfg = SEASONAL_EFFECT_CONFIGS[eventId];
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const count = width < 640 ? cfg.mobileCount : cfg.desktopCount;
    const particles: Particle[] = Array.from({ length: count }, () =>
      createParticle(width, height, cfg, true),
    );

    let rafId = 0;
    let tick = 0;

    const draw = () => {
      tick += 1;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.x += p.vx + Math.sin(tick * p.swayFreq + p.phase) * p.swayAmp;
        p.y += p.vy;
        p.rot += p.vRot;

        if (cfg.direction === 'down' && p.y > height + 20) {
          Object.assign(p, createParticle(width, height, cfg, false));
        } else if (cfg.direction === 'up' && p.y < -20) {
          Object.assign(p, createParticle(width, height, cfg, false));
        }
        if (p.x < -20) p.x = width + 20;
        if (p.x > width + 20) p.x = -20;

        ctx.save();
        ctx.globalAlpha = p.alpha;
        ctx.fillStyle = p.color;

        if (p.shape === 'circle') {
          if (eventId === 'christmas' && p.size > 3.2) {
            ctx.shadowColor = 'rgba(255,255,255,0.85)';
            ctx.shadowBlur = 6;
          }
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'spark') {
          ctx.shadowColor = p.color;
          ctx.shadowBlur = 10;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.shape === 'petal') {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.48, 0, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.fillRect(-p.size * 0.6, -p.size * 0.32, p.size * 1.2, p.size * 0.64);
        }

        ctx.restore();
      }

      rafId = window.requestAnimationFrame(draw);
    };

    window.addEventListener('resize', resize);
    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [eventId, enabled]);

  if (!enabled || eventId === 'default') return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-seasonal-effect={eventId}
      className="pointer-events-none fixed inset-0 z-20 h-full w-full"
    />
  );
}
