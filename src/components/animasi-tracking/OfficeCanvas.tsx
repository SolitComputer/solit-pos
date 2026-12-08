"use client";

import { useEffect, useRef } from "react";
import { CANVAS_W, CANVAS_H } from "./officeLayout";
import { createNpc, updateNpc, type Mode } from "./npc";
import {
  drawStaticScene,
  drawPoolRipples,
  drawNpc,
  drawLabels,
  initParticles,
  updateAndDrawParticles,
  type Particle,
} from "./sprites";

export default function OfficeCanvas({ mode, count }: { mode: Mode; count: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef<Mode>(mode);
  const countRef = useRef<number>(count);

  useEffect(() => { modeRef.current = mode; }, [mode]);
  useEffect(() => { countRef.current = count; }, [count]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const _ctx = canvas.getContext("2d");
    if (!_ctx) return;
    const ctx: CanvasRenderingContext2D = _ctx;

    let scale = 0;
    const offscreen = document.createElement("canvas");

    function rebuild() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const cssW = canvas!.getBoundingClientRect().width || CANVAS_W;
      const s = (cssW * dpr) / CANVAS_W;
      if (scale > 0 && Math.abs(s - scale) < 0.02) return;
      scale = s;
      const bw = Math.round(CANVAS_W * scale);
      const bh = Math.round(CANVAS_H * scale);
      canvas!.width = bw;
      canvas!.height = bh;
      offscreen.width = bw;
      offscreen.height = bh;
      const offCtx = offscreen.getContext("2d");
      if (offCtx) {
        offCtx.setTransform(scale, 0, 0, scale, 0, 0);
        drawStaticScene(offCtx);
      }
    }

    rebuild();

    const ro = new ResizeObserver(() => rebuild());
    ro.observe(canvas);

    const particles: Particle[] = initParticles(18);
    const npc = createNpc();
    let raf = 0;
    let frame = 0;

    function loop() {
      frame++;

      if (frame % 30 === 0) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const cssW = canvas!.getBoundingClientRect().width;
        if (cssW > 0) {
          const s = (cssW * dpr) / CANVAS_W;
          if (Math.abs(s - scale) > 0.02) rebuild();
        }
      }

      updateNpc(npc, modeRef.current);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(offscreen, 0, 0);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);

      drawPoolRipples(ctx, frame);
      drawNpc(ctx, npc, frame, countRef.current);
      updateAndDrawParticles(ctx, particles);
      drawLabels(ctx);

      raf = requestAnimationFrame(loop);
    }
    loop();

    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={CANVAS_W}
      height={CANVAS_H}
      className="w-full h-auto block"
    />
  );
}
