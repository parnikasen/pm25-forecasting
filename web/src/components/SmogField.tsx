import { useEffect, useRef } from "react";

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  drift: number;
  phase: number;
  fade: number;
  dying: boolean;
}

export function SmogField({ pm, reduced }: { pm: number | null; reduced: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const level = useRef(60);
  level.current = pm ?? 60;

  useEffect(() => {
    const canvas = canvasRef.current;
    const host = canvas?.parentElement;
    if (!canvas || !host) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let w = 0;
    let h = 0;
    const particles: Particle[] = [];
    const mouse = { x: -9999, y: -9999 };
    let tick = 0;
    let frame = 0;
    let visible = true;

    const resize = () => {
      const r = canvas.getBoundingClientRect();
      w = r.width;
      h = r.height;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const spawn = (): Particle => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: 0,
      vy: 0,
      r: 0.7 + Math.random() ** 2 * 3.4,
      a: 0.18 + Math.random() * 0.5,
      drift: 0.12 + Math.random() * 0.4,
      phase: Math.random() * Math.PI * 2,
      fade: reduced ? 1 : 0,
      dying: false,
    });
    const target = () => Math.round(Math.min(1500, 50 + level.current * 4.6) * Math.min(1.2, (w * h) / (1300 * 680)));
    const blobs = Array.from({ length: 9 }, (_, i) => ({ x: Math.random(), y: 0.15 + Math.random() * 0.75, r: 160 + Math.random() * 220, v: 0.00006 + Math.random() * 0.00012, k: i }));

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      const dark = document.documentElement.dataset.theme === "dark";
      const rgb = dark ? "226,214,200" : "104,74,48";
      const haze = Math.min(0.26, level.current / 800) * (dark ? 0.8 : 1);
      for (const b of blobs) {
        b.x = (b.x + b.v) % 1.2;
        const bx = b.x * (w + 400) - 200;
        const by = b.y * h;
        const g = ctx.createRadialGradient(bx, by, 0, bx, by, b.r);
        g.addColorStop(0, `rgba(${rgb},${haze})`);
        g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(bx - b.r, by - b.r, b.r * 2, b.r * 2);
      }
      ctx.fillStyle = `rgb(${rgb})`;
      for (const p of particles) {
        ctx.globalAlpha = p.a * p.fade * (dark ? 0.8 : 0.72);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      if (mouse.x > -999) {
        ctx.globalAlpha = dark ? 0.16 : 0.12;
        ctx.strokeStyle = `rgb(${rgb})`;
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 6]);
        ctx.beginPath();
        ctx.arc(mouse.x, mouse.y, 150, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.globalAlpha = 1;
    };

    const step = () => {
      frame = 0;
      if (!visible) return;
      tick += 1;
      const want = target();
      const alive = particles.filter((p) => !p.dying).length;
      if (alive < want) for (let i = 0; i < Math.min(14, want - alive); i++) particles.push(spawn());
      else if (alive > want) {
        let remove = Math.min(14, alive - want);
        for (const p of particles) {
          if (remove <= 0) break;
          if (!p.dying) {
            p.dying = true;
            remove -= 1;
          }
        }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        const dx = p.x - mouse.x;
        const dy = p.y - mouse.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < 150 * 150) {
          const d = Math.sqrt(d2) || 1;
          const f = (1 - d / 150) ** 2 * 1.8;
          p.vx += (dx / d) * f;
          p.vy += (dy / d) * f;
        }
        p.vx = p.vx * 0.93 + (p.drift + Math.cos(tick * 0.004 + p.phase) * 0.15) * 0.07;
        p.vy = p.vy * 0.93 + Math.sin(tick * 0.006 + p.phase) * 0.18 * 0.07;
        p.x += p.vx;
        p.y += p.vy;
        if (p.x > w + 8) p.x = -8;
        else if (p.x < -8) p.x = w + 8;
        if (p.y > h + 8) p.y = -8;
        else if (p.y < -8) p.y = h + 8;
        p.fade = p.dying ? p.fade - 0.025 : Math.min(1, p.fade + 0.015);
        if (p.dying && p.fade <= 0) particles.splice(i, 1);
      }
      draw();
      frame = requestAnimationFrame(step);
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (reduced) draw();
    });
    ro.observe(canvas);

    if (reduced) {
      for (let i = 0; i < target(); i++) particles.push(spawn());
      draw();
      return () => ro.disconnect();
    }

    const toLocal = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onMove = (e: PointerEvent) => Object.assign(mouse, toLocal(e));
    const onLeave = () => Object.assign(mouse, { x: -9999, y: -9999 });
    const onDown = (e: PointerEvent) => {
      if ((e.target as Element).closest("a, button, input, select")) return;
      const c = toLocal(e);
      for (const p of particles) {
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 320) {
          const f = (1 - d / 320) * 14;
          p.vx += (dx / d) * f;
          p.vy += (dy / d) * f;
        }
      }
    };
    host.addEventListener("pointermove", onMove);
    host.addEventListener("pointerleave", onLeave);
    host.addEventListener("pointerdown", onDown);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !frame) frame = requestAnimationFrame(step);
    });
    io.observe(canvas);
    const onVisibility = () => {
      visible = !document.hidden;
      if (visible && !frame) frame = requestAnimationFrame(step);
    };
    document.addEventListener("visibilitychange", onVisibility);
    frame = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(frame);
      ro.disconnect();
      io.disconnect();
      host.removeEventListener("pointermove", onMove);
      host.removeEventListener("pointerleave", onLeave);
      host.removeEventListener("pointerdown", onDown);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [reduced]);

  return <canvas ref={canvasRef} className="smog-canvas" aria-hidden="true" />;
}
