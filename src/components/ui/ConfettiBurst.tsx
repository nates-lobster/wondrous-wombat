import React, { useEffect, useRef } from 'react';
import { Portal, Z_TOAST } from './Portal';
import { hapticChapterCelebration, hapticLessonCelebration } from '../../core/haptics';

export const CELEBRATION_EVENT = 'osmosis:celebrate';

export type CelebrationKind = 'lesson' | 'chapter';

export interface CelebrationDetail {
  kind: CelebrationKind;
}

/**
 * Triggers haptic celebration and sprays confetti across the viewport.
 */
export function triggerCelebration(kind: CelebrationKind) {
  if (kind === 'chapter') {
    hapticChapterCelebration();
  } else {
    hapticLessonCelebration();
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<CelebrationDetail>(CELEBRATION_EVENT, { detail: { kind } }));
  }
}

interface ConfettiPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  color: string;
  rotation: number;
  vr: number;
  tiltPhase: number;
  tiltSpeed: number;
  shape: 'rect' | 'circle' | 'ribbon';
  alpha: number;
  life: number;
  maxLife: number;
}

const PALETTE = [
  '#2FB87E',
  '#4AE3A1',
  '#DDA03E',
  '#FBBF24',
  '#8663C9',
  '#C4A7F5',
  '#4EA0D8',
  '#E05870',
];

export function ConfettiBurst() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const piecesRef = useRef<ConfettiPiece[]>([]);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const startLoop = () => {
      if (rafRef.current !== null) return;

      const tick = () => {
        const canvas = canvasRef.current;
        if (!canvas) {
          rafRef.current = null;
          return;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          rafRef.current = null;
          return;
        }

        const dpr = window.devicePixelRatio || 1;
        const w = window.innerWidth;
        const h = window.innerHeight;
        if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
          canvas.width = Math.floor(w * dpr);
          canvas.height = Math.floor(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const next: ConfettiPiece[] = [];
        for (const p of piecesRef.current) {
          p.life += 1;
          if (p.life >= p.maxLife || p.y > h + 40) continue;

          p.vy += 0.28; // gravity
          p.vx *= 0.985; // drag
          p.vy *= 0.992;
          p.x += p.vx + Math.sin(p.tiltPhase) * 0.45;
          p.y += p.vy;
          p.rotation += p.vr;
          p.tiltPhase += p.tiltSpeed;

          const fadeStart = p.maxLife * 0.68;
          const alpha =
            p.life > fadeStart
              ? Math.max(0, 1 - (p.life - fadeStart) / (p.maxLife - fadeStart))
              : 1;

          ctx.save();
          ctx.globalAlpha = alpha * p.alpha;
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rotation);
          ctx.scale(1, Math.cos(p.tiltPhase));
          ctx.fillStyle = p.color;

          if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, p.w * 0.48, 0, Math.PI * 2);
            ctx.fill();
          } else if (p.shape === 'ribbon') {
            ctx.fillRect(-p.w * 0.35, -p.h * 0.9, p.w * 0.7, p.h * 1.8);
          } else {
            ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          }
          ctx.restore();
          next.push(p);
        }

        piecesRef.current = next;
        if (next.length > 0) {
          rafRef.current = window.requestAnimationFrame(tick);
        } else {
          ctx.clearRect(0, 0, w, h);
          rafRef.current = null;
        }
      };

      rafRef.current = window.requestAnimationFrame(tick);
    };

    const spawnBurst = (
      originX: number,
      originY: number,
      count: number,
      angleCenterDeg: number,
      spreadDeg: number,
      minSpeed: number,
      maxSpeed: number,
      maxLife: number
    ) => {
      const shapes: ConfettiPiece['shape'][] = ['rect', 'rect', 'ribbon', 'circle'];
      for (let i = 0; i < count; i++) {
        const angle = ((angleCenterDeg + (Math.random() - 0.5) * spreadDeg) * Math.PI) / 180;
        const speed = minSpeed + Math.random() * (maxSpeed - minSpeed);
        piecesRef.current.push({
          x: originX + (Math.random() - 0.5) * 18,
          y: originY + (Math.random() - 0.5) * 12,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          w: 7 + Math.random() * 5,
          h: 4.5 + Math.random() * 4,
          color: PALETTE[Math.floor(Math.random() * PALETTE.length)],
          rotation: Math.random() * Math.PI * 2,
          vr: (Math.random() - 0.5) * 0.24,
          tiltPhase: Math.random() * Math.PI * 2,
          tiltSpeed: 0.08 + Math.random() * 0.14,
          shape: shapes[i % shapes.length],
          alpha: 0.94,
          life: 0,
          maxLife: maxLife + Math.floor(Math.random() * 28),
        });
      }
    };

    const onCelebrate = (e: Event) => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const kind = (e as CustomEvent<CelebrationDetail>).detail?.kind || 'lesson';
      const w = window.innerWidth;
      const h = window.innerHeight;

      if (kind === 'chapter') {
        spawnBurst(w * 0.18, h * 0.72, 46, -68, 44, 11, 20, 145);
        spawnBurst(w * 0.82, h * 0.72, 46, -112, 44, 11, 20, 145);
        spawnBurst(w * 0.5, h * 0.78, 44, -90, 56, 12, 21, 150);
      } else {
        spawnBurst(w * 0.5, h * 0.78, 68, -90, 68, 10, 18.5, 118);
      }
      startLoop();
    };

    window.addEventListener(CELEBRATION_EVENT, onCelebrate);
    return () => {
      window.removeEventListener(CELEBRATION_EVENT, onCelebrate);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  return (
    <Portal>
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full"
        style={{ zIndex: Z_TOAST + 10 }}
      />
    </Portal>
  );
}
