'use client';

import { useEffect, useRef } from 'react';

interface Particle {
  baseX: number;
  baseY: number;
  offsetX: number;
  offsetY: number;
  size: number;
  alpha: number;
  phase: number;
  speed: number;
  tone: 'accent' | 'muted' | 'bright';
}

const PARTICLE_COUNT = 2100;

// детерминированный генератор, чтобы облако точек ложилось воспроизводимо без случайных провалов
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateParticles(): Particle[] {
  const rand = createSeededRandom(20261202);
  const particles: Particle[] = [];

  // 4 орбитальных кластера-кольца в духе контурных вихрей lugano и кластеризации активов
  const rings = [
    { cx: 0.46, cy: 0.62, r: 0.022, count: 65 },
    { cx: 0.56, cy: 0.46, r: 0.03, count: 80 },
    { cx: 0.68, cy: 0.58, r: 0.018, count: 55 },
    { cx: 0.82, cy: 0.34, r: 0.036, count: 90 },
  ];

  for (const ring of rings) {
    for (let i = 0; i < ring.count; i += 1) {
      const angle = (i / ring.count) * Math.PI * 2 + rand() * 0.14;
      const radius = ring.r * (0.92 + rand() * 0.16);
      particles.push({
        baseX: ring.cx + Math.cos(angle) * radius * 0.72,
        baseY: ring.cy + Math.sin(angle) * radius,
        offsetX: 0,
        offsetY: 0,
        size: rand() > 0.45 ? 1.8 : 1.4,
        alpha: 0.42 + rand() * 0.48,
        phase: rand() * Math.PI * 2,
        speed: 0.4 + rand() * 0.6,
        tone: rand() > 0.25 ? 'accent' : 'bright',
      });
    }
  }

  // основное диагональное облако справа и по центру (левая треть под текстом остаётся чистой)
  while (particles.length < PARTICLE_COUNT) {
    const u = rand();
    // смещаем плотность в правую половину и верхний правый край
    const rawX = 0.26 + Math.pow(u, 0.68) * 0.78;
    const waveCenter =
      0.86 -
      (rawX - 0.26) * 0.72 +
      Math.sin(rawX * 9.2) * 0.07 +
      Math.cos(rawX * 16.5) * 0.035;

    // гауссоподобный разброс через сумму двух равномерных случайных величин
    const spread = (rand() + rand() - 1) * (0.28 + rawX * 0.16);
    const rawY = waveCenter + spread;

    if (rawY < 0.02 || rawY > 0.98) {
      continue;
    }

    // режем лишний шум в нижнем левом углу, где стоит крупный заголовок
    if (rawX < 0.42 && rawY > 0.58 && rand() < 0.78) {
      continue;
    }

    const toneRoll = rand();
    const tone: Particle['tone'] =
      toneRoll < 0.62 ? 'accent' : toneRoll < 0.88 ? 'muted' : 'bright';

    particles.push({
      baseX: rawX,
      baseY: rawY,
      offsetX: 0,
      offsetY: 0,
      size: rand() > 0.82 ? 2.2 : rand() > 0.35 ? 1.7 : 1.3,
      alpha: 0.18 + rand() * 0.72,
      phase: rand() * Math.PI * 2,
      speed: 0.35 + rand() * 0.75,
      tone,
    });
  }

  return particles;
}

export function PointCloudCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const particles = generateParticles();
    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let isVisible = true;
    let isDarkTheme = document.documentElement.getAttribute('data-theme') !== 'light';

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

    const pointer = { x: -9999, y: -9999, active: false };

    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    function drawFrame(timeSec: number, animate: boolean) {
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const accentColor = isDarkTheme ? '217, 245, 83' : '74, 83, 28';
      const mutedColor = isDarkTheme ? '184, 207, 74' : '90, 96, 108';
      const brightColor = isDarkTheme ? '236, 236, 224' : '18, 18, 22';

      const repelRadius = 135;
      const repelRadiusSq = repelRadius * repelRadius;

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        const driftX = animate ? Math.sin(timeSec * p.speed + p.phase) * 3.5 : 0;
        const driftY = animate ? Math.cos(timeSec * p.speed * 0.85 + p.phase) * 3.5 : 0;

        const targetX = p.baseX * width + driftX;
        const targetY = p.baseY * height + driftY;

        if (animate && pointer.active) {
          const dx = targetX + p.offsetX - pointer.x;
          const dy = targetY + p.offsetY - pointer.y;
          const distSq = dx * dx + dy * dy;

          if (distSq < repelRadiusSq && distSq > 0.01) {
            const dist = Math.sqrt(distSq);
            const force = ((repelRadius - dist) / repelRadius) * 18;
            p.offsetX += ((dx / dist) * force - p.offsetX) * 0.16;
            p.offsetY += ((dy / dist) * force - p.offsetY) * 0.16;
          } else {
            p.offsetX *= 0.91;
            p.offsetY *= 0.91;
          }
        } else {
          p.offsetX *= 0.9;
          p.offsetY *= 0.9;
        }

        const rgb =
          p.tone === 'accent' ? accentColor : p.tone === 'muted' ? mutedColor : brightColor;

        // только чёткие угловатые квадратики без размытия и скруглений
        ctx.fillStyle = `rgba(${rgb}, ${p.alpha})`;
        ctx.fillRect(
          Math.round(targetX + p.offsetX),
          Math.round(targetY + p.offsetY),
          p.size,
          p.size
        );
      }
    }

    function loop(nowMs: number) {
      if (!isVisible || document.hidden || reducedMotion) {
        rafId = 0;
        return;
      }
      drawFrame(nowMs * 0.001, true);
      rafId = window.requestAnimationFrame(loop);
    }

    function startLoop() {
      if (reducedMotion) {
        drawFrame(0, false);
        return;
      }
      if (!rafId && isVisible && !document.hidden) {
        rafId = window.requestAnimationFrame(loop);
      }
    }

    function stopLoop() {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    }

    function onPointerMove(event: PointerEvent) {
      if (!canvas || !finePointer) return;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) {
        pointer.x = x;
        pointer.y = y;
        pointer.active = true;
      } else {
        pointer.active = false;
      }
    }

    function onVisibilityChange() {
      if (document.hidden) {
        stopLoop();
      } else {
        startLoop();
      }
    }

    const themeObserver = new MutationObserver(() => {
      isDarkTheme = document.documentElement.getAttribute('data-theme') !== 'light';
      if (reducedMotion) {
        drawFrame(0, false);
      }
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });

    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
        if (isVisible) {
          startLoop();
        } else {
          stopLoop();
        }
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(canvas);

    const resizeObserver = new ResizeObserver(() => {
      resize();
      if (reducedMotion) {
        drawFrame(0, false);
      }
    });
    resizeObserver.observe(canvas);

    resize();
    startLoop();

    if (finePointer && !reducedMotion) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      stopLoop();
      themeObserver.disconnect();
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
