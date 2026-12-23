import { useEffect, useRef, type MutableRefObject } from 'react';
import type { OrbState } from '../types/nova';

interface NovaOrbProps {
  state: OrbState;
  size?: number;
  dark?: boolean;
  audioLevelRef?: MutableRefObject<number>;
  onClick?: () => void;
  ariaLabel?: string;
}

interface Particle {
  angle: number;
  radius: number;
  speed: number;
  size: number;
  phase: number;
}

export function NovaOrb({
  state,
  size = 216,
  dark = true,
  audioLevelRef,
  onClick,
  ariaLabel,
}: NovaOrbProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<OrbState>(state);
  const darkRef = useRef<boolean>(dark);
  const levelRefProp = useRef<MutableRefObject<number> | undefined>(audioLevelRef);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    darkRef.current = dark;
  }, [dark]);

  useEffect(() => {
    levelRefProp.current = audioLevelRef;
  }, [audioLevelRef]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const baseRadius = size * 0.245;

    const particles: Particle[] = Array.from({ length: 24 }, (_, i) => ({
      angle: (i / 24) * Math.PI * 2,
      radius: baseRadius * (1.28 + (i % 4) * 0.12),
      speed: (i % 2 === 0 ? 1 : -1) * (0.22 + (i % 5) * 0.06),
      size: 0.9 + (i % 3) * 0.55,
      phase: i * 1.13,
    }));

    let rafId = 0;
    let time = 0;
    let energy = 0;
    let smoothLevel = 0;
    let lastTs = performance.now();

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;

      const currentState = stateRef.current;
      const isDark = darkRef.current;
      const targetLevel = Math.min(1, Math.max(0, levelRefProp.current?.current ?? 0));
      smoothLevel += (targetLevel - smoothLevel) * Math.min(1, dt * 18);

      const targetSpeed =
        currentState === 'interrupted'
          ? 3.8
          : currentState === 'processing'
            ? 2.8
            : currentState === 'speaking'
              ? 1.9 + smoothLevel * 1.4
              : currentState === 'listening'
                ? 1.35 + smoothLevel * 1.2
                : currentState === 'error'
                  ? 0.45
                  : 0.58;

      const targetEnergy =
        currentState === 'interrupted'
          ? 0.95
          : currentState === 'speaking'
            ? 0.65 + smoothLevel * 0.85
            : currentState === 'listening'
              ? 0.5 + smoothLevel * 0.75
              : currentState === 'processing'
                ? 0.72
                : currentState === 'error'
                  ? 0.35
                  : 0.12;

      energy += (targetEnergy - energy) * Math.min(1, dt * 9);
      time += prefersReduced ? 0 : dt * targetSpeed;

      ctx.clearRect(0, 0, size, size);

      const maxHalo = size * 0.49;
      const haloRadius = Math.min(
        maxHalo,
        baseRadius * (1.7 + Math.sin(time * 1.25) * 0.04 + Math.min(0.32, energy * 0.22))
      );
      const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.24, cx, cy, haloRadius);
      if (currentState === 'error') {
        halo.addColorStop(0, isDark ? 'rgba(245, 158, 11, 0.34)' : 'rgba(217, 119, 6, 0.24)');
        halo.addColorStop(0.55, isDark ? 'rgba(244, 63, 94, 0.14)' : 'rgba(225, 29, 72, 0.09)');
        halo.addColorStop(1, 'rgba(244, 63, 94, 0)');
      } else if (currentState === 'interrupted') {
        halo.addColorStop(0, isDark ? 'rgba(103, 232, 249, 0.48)' : 'rgba(6, 182, 212, 0.3)');
        halo.addColorStop(0.55, isDark ? 'rgba(56, 189, 248, 0.2)' : 'rgba(14, 165, 233, 0.12)');
        halo.addColorStop(1, 'rgba(6, 182, 212, 0)');
      } else if (currentState === 'listening') {
        halo.addColorStop(0, isDark ? 'rgba(56, 189, 248, 0.38)' : 'rgba(14, 165, 233, 0.24)');
        halo.addColorStop(0.55, isDark ? 'rgba(59, 130, 246, 0.16)' : 'rgba(59, 130, 246, 0.10)');
        halo.addColorStop(1, 'rgba(59, 130, 246, 0)');
      } else if (currentState === 'speaking') {
        halo.addColorStop(0, isDark ? 'rgba(139, 92, 246, 0.40)' : 'rgba(124, 58, 237, 0.22)');
        halo.addColorStop(0.5, isDark ? 'rgba(59, 130, 246, 0.19)' : 'rgba(59, 130, 246, 0.11)');
        halo.addColorStop(1, 'rgba(124, 58, 237, 0)');
      } else if (currentState === 'processing') {
        halo.addColorStop(0, isDark ? 'rgba(99, 102, 241, 0.38)' : 'rgba(79, 70, 229, 0.22)');
        halo.addColorStop(0.55, isDark ? 'rgba(56, 189, 248, 0.15)' : 'rgba(56, 189, 248, 0.09)');
        halo.addColorStop(1, 'rgba(99, 102, 241, 0)');
      } else {
        halo.addColorStop(0, isDark ? 'rgba(59, 130, 246, 0.26)' : 'rgba(59, 130, 246, 0.17)');
        halo.addColorStop(0.55, isDark ? 'rgba(124, 58, 237, 0.11)' : 'rgba(124, 58, 237, 0.07)');
        halo.addColorStop(1, 'rgba(59, 130, 246, 0)');
      }
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // INTERRUPTED: Crisp luminous quick snap ripple transitioning back to listening
      if (currentState === 'interrupted' && size >= 80) {
        const snapR = Math.min(size * 0.47, baseRadius * (1.28 + Math.sin(time * 3) * 0.14));
        ctx.beginPath();
        ctx.arc(cx, cy, snapR, 0, Math.PI * 2);
        ctx.strokeStyle = isDark ? 'rgba(103, 232, 249, 0.85)' : 'rgba(6, 182, 212, 0.75)';
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }

      // LISTENING: Animated blue radial sound waves scaled strictly by actual mic level
      if (currentState === 'listening' && size >= 80) {
        const waveCount = 3;
        for (let w = 0; w < waveCount; w++) {
          const cycle = (time * 0.65 + w / waveCount) % 1;
          const ringR = baseRadius * (1.12 + cycle * (0.64 + smoothLevel * 0.3));
          if (ringR < size * 0.48) {
            const alpha = (1 - cycle) * (0.3 + smoothLevel * 0.42);
            ctx.beginPath();
            ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
            ctx.strokeStyle = isDark
              ? `rgba(56, 189, 248, ${alpha})`
              : `rgba(14, 165, 233, ${alpha * 0.85})`;
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
        }
      }

      // Audio-reactive radial equalizer ticks during real listening/speaking activity
      if (
        (currentState === 'listening' || currentState === 'speaking') &&
        size >= 110 &&
        smoothLevel > 0.02
      ) {
        const ticks = 32;
        const innerR = baseRadius * 1.18;
        ctx.save();
        ctx.translate(cx, cy);
        for (let i = 0; i < ticks; i++) {
          const angle = (i / ticks) * Math.PI * 2;
          const harmonic = 0.5 + 0.5 * Math.sin(i * 1.7 + time * 4.2);
          const len = Math.min(size * 0.14, (3 + smoothLevel * 20) * (0.45 + harmonic * 0.55));
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle) * innerR, Math.sin(angle) * innerR);
          ctx.lineTo(Math.cos(angle) * (innerR + len), Math.sin(angle) * (innerR + len));
          ctx.strokeStyle =
            currentState === 'speaking'
              ? isDark
                ? `rgba(167, 139, 250, ${0.35 + smoothLevel * 0.5})`
                : `rgba(124, 58, 237, ${0.3 + smoothLevel * 0.45})`
              : isDark
                ? `rgba(56, 189, 248, ${0.35 + smoothLevel * 0.5})`
                : `rgba(14, 165, 233, ${0.3 + smoothLevel * 0.45})`;
          ctx.lineWidth = 1.5;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }

      // PROCESSING / THINKING: Smooth rotating dual energy arcs
      if (currentState === 'processing' && size >= 80) {
        const arcR = baseRadius * 1.42;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(time * 1.8);
        ctx.beginPath();
        ctx.arc(0, 0, arcR, 0, Math.PI * 0.72);
        ctx.strokeStyle = isDark ? 'rgba(96, 165, 250, 0.75)' : 'rgba(37, 99, 235, 0.68)';
        ctx.lineWidth = 2.1;
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.rotate(Math.PI);
        ctx.beginPath();
        ctx.arc(0, 0, arcR * 1.12, 0, Math.PI * 0.58);
        ctx.strokeStyle = isDark ? 'rgba(167, 139, 250, 0.65)' : 'rgba(124, 58, 237, 0.58)';
        ctx.lineWidth = 1.7;
        ctx.stroke();
        ctx.restore();
      } else if (size >= 80 && currentState !== 'interrupted') {
        const ringConfigs = [
          {
            r: baseRadius * (1.36 + smoothLevel * 0.14),
            tilt: 0.42,
            rot: time * 0.35,
            color:
              currentState === 'error'
                ? 'rgba(251, 191, 36, 0.38)'
                : isDark
                  ? 'rgba(96, 165, 250, 0.28)'
                  : 'rgba(37, 99, 235, 0.22)',
            dash: [18, 12, 4, 12],
          },
          {
            r: baseRadius * (1.52 + smoothLevel * 0.1),
            tilt: -0.36,
            rot: -time * 0.26,
            color:
              currentState === 'error'
                ? 'rgba(244, 63, 94, 0.32)'
                : isDark
                  ? 'rgba(167, 139, 250, 0.22)'
                  : 'rgba(124, 58, 237, 0.18)',
            dash: [26, 18],
          },
        ];
        for (const rc of ringConfigs) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(rc.tilt + Math.sin(time * 0.4) * 0.08);
          ctx.scale(1, 0.42 + Math.min(0.16, energy * 0.08));
          ctx.rotate(rc.rot);
          ctx.beginPath();
          ctx.setLineDash(rc.dash);
          ctx.arc(0, 0, rc.r, 0, Math.PI * 2);
          ctx.strokeStyle = rc.color;
          ctx.lineWidth = 1.1;
          ctx.stroke();
          ctx.restore();
        }
        ctx.setLineDash([]);
      }

      const breath =
        1 +
        Math.sin(time * 1.8) * (0.02 + Math.min(0.06, energy * 0.04)) +
        smoothLevel * (currentState === 'speaking' ? 0.2 : currentState === 'listening' ? 0.14 : 0);
      const rMain = Math.min(size * 0.39, baseRadius * breath);

      const coreGrad = ctx.createRadialGradient(
        cx - rMain * 0.28,
        cy - rMain * 0.28,
        rMain * 0.06,
        cx,
        cy,
        rMain * 1.05
      );

      if (currentState === 'error') {
        coreGrad.addColorStop(0, '#FEF3C7');
        coreGrad.addColorStop(0.38, '#F59E0B');
        coreGrad.addColorStop(0.76, '#E11D48');
        coreGrad.addColorStop(1, isDark ? '#3F0A1A' : '#881337');
      } else if (currentState === 'interrupted') {
        coreGrad.addColorStop(0, '#FFFFFF');
        coreGrad.addColorStop(0.36, '#67E8F9');
        coreGrad.addColorStop(0.75, '#0284C7');
        coreGrad.addColorStop(1, isDark ? '#082F49' : '#0369A1');
      } else if (currentState === 'listening') {
        coreGrad.addColorStop(0, '#E0F2FE');
        coreGrad.addColorStop(0.32, '#38BDF8');
        coreGrad.addColorStop(0.72, '#2563EB');
        coreGrad.addColorStop(1, isDark ? '#1E1B4B' : '#3730A3');
      } else if (currentState === 'speaking') {
        coreGrad.addColorStop(0, '#F5F3FF');
        coreGrad.addColorStop(0.3, '#60A5FA');
        coreGrad.addColorStop(0.68, '#7C3AED');
        coreGrad.addColorStop(1, isDark ? '#1E1B4B' : '#4C1D95');
      } else {
        coreGrad.addColorStop(0, isDark ? '#DBEAFE' : '#EFF6FF');
        coreGrad.addColorStop(0.28, '#60A5FA');
        coreGrad.addColorStop(0.65, '#3B82F6');
        coreGrad.addColorStop(0.9, '#6D28D9');
        coreGrad.addColorStop(1, isDark ? '#0F172A' : '#312E81');
      }

      ctx.save();
      ctx.beginPath();
      const segments = 96;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const waveAmp =
          currentState === 'interrupted'
            ? rMain * 0.06
            : currentState === 'speaking'
              ? rMain * (0.04 + smoothLevel * 0.12)
              : currentState === 'listening'
                ? rMain * (0.025 + smoothLevel * 0.09)
                : currentState === 'processing'
                  ? rMain * 0.055
                  : rMain * 0.02;
        const offset =
          Math.sin(a * 3 + time * 2.1) * waveAmp * 0.55 +
          Math.cos(a * 5 - time * 1.7) * waveAmp * 0.35 +
          Math.sin(a * 2 + time * 3.1) * waveAmp * 0.25;
        const rr = rMain + offset;
        const x = cx + Math.cos(a) * rr;
        const y = cy + Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = coreGrad;
      ctx.fill();
      ctx.clip();

      const ribbonCount = 3;
      for (let r = 0; r < ribbonCount; r++) {
        const phase = time * (1.2 + r * 0.35) + r * 2.09;
        const rx = cx + Math.cos(phase) * rMain * 0.36;
        const ry = cy + Math.sin(phase * 0.8) * rMain * 0.28;
        const rg = ctx.createRadialGradient(rx, ry, 0, rx, ry, rMain * 0.82);
        if (currentState === 'error') {
          rg.addColorStop(0, r === 0 ? 'rgba(253, 224, 71, 0.55)' : 'rgba(251, 113, 133, 0.45)');
          rg.addColorStop(1, 'rgba(244, 63, 94, 0)');
        } else if (r === 0) {
          rg.addColorStop(0, 'rgba(186, 230, 253, 0.72)');
          rg.addColorStop(1, 'rgba(56, 189, 248, 0)');
        } else if (r === 1) {
          rg.addColorStop(0, 'rgba(196, 181, 253, 0.65)');
          rg.addColorStop(1, 'rgba(124, 58, 237, 0)');
        } else {
          rg.addColorStop(0, 'rgba(255, 255, 255, 0.48)');
          rg.addColorStop(1, 'rgba(59, 130, 246, 0)');
        }
        ctx.fillStyle = rg;
        ctx.beginPath();
        ctx.arc(rx, ry, rMain * 0.82, 0, Math.PI * 2);
        ctx.fill();
      }

      const spec = ctx.createRadialGradient(
        cx - rMain * 0.34,
        cy - rMain * 0.38,
        rMain * 0.04,
        cx - rMain * 0.2,
        cy - rMain * 0.25,
        rMain * 0.58
      );
      spec.addColorStop(0, 'rgba(255, 255, 255, 0.66)');
      spec.addColorStop(0.45, 'rgba(255, 255, 255, 0.14)');
      spec.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = spec;
      ctx.fillRect(cx - rMain * 1.2, cy - rMain * 1.2, rMain * 2.4, rMain * 2.4);

      ctx.restore();

      if (size >= 110) {
        for (const p of particles) {
          const a = p.angle + time * p.speed;
          const wobble = Math.sin(time * 2.2 + p.phase) * (3.5 + energy * 6);
          const rr = Math.min(size * 0.47, p.radius + wobble);
          const px = cx + Math.cos(a) * rr;
          const py = cy + Math.sin(a) * rr * 0.86;
          const alpha =
            (0.26 + 0.32 * (0.5 + 0.5 * Math.sin(time * 2.5 + p.phase))) *
            (0.7 + Math.min(0.45, energy * 0.4));
          ctx.fillStyle =
            currentState === 'error'
              ? `rgba(251, 191, 36, ${Math.min(0.85, alpha)})`
              : isDark
                ? `rgba(186, 230, 253, ${Math.min(0.9, alpha)})`
                : `rgba(59, 130, 246, ${Math.min(0.75, alpha * 0.8)})`;
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (!prefersReduced) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [size]);

  const InteractiveTag = onClick ? 'button' : 'div';

  return (
    <InteractiveTag
      {...(onClick
        ? {
            type: 'button' as const,
            onClick,
            'aria-label': ariaLabel ?? `NOVA voice orb, state ${state}`,
          }
        : {})}
      data-testid="nova-orb"
      data-state={state}
      className={`relative inline-flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/70 transition-transform duration-200 ${
        onClick ? 'cursor-pointer hover:scale-[1.03] active:scale-[0.98]' : ''
      }`}
      style={{ width: size, height: size }}
    >
      <canvas
        ref={canvasRef}
        className="block pointer-events-none"
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
    </InteractiveTag>
  );
}
