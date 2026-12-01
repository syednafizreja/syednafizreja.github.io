// Site-wide structural underdrawing. The lines drift on their own. A pointer
// bends them and pulls the key light. When the pointer stops, the drift resumes.
// Reduced motion draws one still frame. The canvas is decoration.
// Block-scoped: the page scripts are bundled into one scope.

{
const canvas = document.querySelector<HTMLCanvasElement>('[data-field]');

if (canvas) {
  const surface = canvas;
  const ctx = surface.getContext('2d', { alpha: true });
  if (ctx) boot(surface, ctx);
}

function boot(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  let w = 0;
  let h = 0;
  let running = false;
  let raf = 0;
  let seen = true;
  let tracking = false;
  let lastMove = -Infinity;
  let px = 0;
  let py = 0;
  let lx = 0;
  let ly = 0;

  const resize = () => {
    w = window.innerWidth;
    h = window.innerHeight;
    const scale = Math.min(1, 1600 / Math.max(w, 1));
    const bw = Math.max(1, Math.round(w * scale));
    const bh = Math.max(1, Math.round(h * scale));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    ctx.setTransform(bw / Math.max(w, 1), 0, 0, bh / Math.max(h, 1), 0, 0);
    if (lx === 0 && ly === 0) {
      lx = w * 0.22;
      ly = h * 0.14;
    }
  };

  const draw = (now: number) => {
    if (w < 2 || h < 2) return;
    const idle = !tracking || now - lastMove > 700;
    const drift = reduce.matches ? 0 : now;
    let tx = w * (0.22 + 0.1 * Math.sin(drift * 0.00025));
    let ty = h * (0.14 + 0.07 * Math.cos(drift * 0.00018));
    if (!idle) {
      tx = px;
      ty = py;
    }
    const follow = reduce.matches ? 1 : 0.05;
    lx += (tx - lx) * follow;
    ly += (ty - ly) * follow;
    const bend = idle || reduce.matches ? Math.sin(drift * 0.00032) * Math.min(42, w * 0.03) : (px / w - 0.5) * Math.min(110, w * 0.08);

    ctx.clearRect(0, 0, w, h);

    const key = ctx.createRadialGradient(lx, ly, 0, lx, ly, Math.max(w, h) * 0.5);
    key.addColorStop(0, 'rgba(103, 213, 245, 0.24)');
    key.addColorStop(0.38, 'rgba(40, 100, 130, 0.08)');
    key.addColorStop(1, 'rgba(103, 213, 245, 0)');
    ctx.fillStyle = key;
    ctx.fillRect(0, 0, w, h);

    const warmX = w * (0.86 + 0.04 * Math.cos(drift * 0.00021));
    const warmY = h * (0.9 + 0.035 * Math.sin(drift * 0.00016));
    const warm = ctx.createRadialGradient(warmX, warmY, 0, warmX, warmY, Math.max(w, h) * 0.34);
    warm.addColorStop(0, 'rgba(196, 146, 78, 0.11)');
    warm.addColorStop(1, 'rgba(196, 146, 78, 0)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);

    ctx.lineCap = 'round';
    ctx.lineWidth = 1.25;
    const arches = 9;
    for (let i = 0; i < arches; i++) {
      const u = i / (arches - 1);
      const y0 = h * (0.06 + u * 0.88);
      const lift = h * (0.1 + 0.045 * Math.sin(drift * 0.0004 + u * 4.2));
      ctx.beginPath();
      ctx.moveTo(-40, y0 + lift * 0.15);
      ctx.bezierCurveTo(w * 0.28, y0 - lift + bend * (0.35 + u), w * 0.7, y0 - lift * 1.15 - bend * 0.55, w + 40, y0 + lift * 0.2);
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(217, 164, 91, 0.16)' : 'rgba(176, 220, 232, 0.14)';
      ctx.stroke();
    }

    const bays = 8;
    for (let i = 0; i < bays; i++) {
      const u = (i + 0.5) / bays;
      const x = w * u + Math.sin(drift * 0.00027 + i * 0.8) * 12 + bend * 0.15;
      ctx.beginPath();
      ctx.moveTo(x, -10);
      ctx.quadraticCurveTo(x + bend * 0.35, h * 0.5, x - bend * 0.2, h + 10);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.09)';
      ctx.stroke();
    }
  };

  const stop = () => {
    running = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const frame = (now: number) => {
    raf = 0;
    draw(now);
    if (running) raf = requestAnimationFrame(frame);
  };
  const start = () => {
    if (reduce.matches) {
      draw(0);
      return;
    }
    if (!seen || document.hidden) return;
    running = true;
    if (!raf) raf = requestAnimationFrame(frame);
  };

  if (fine.matches) {
    window.addEventListener('pointermove', (event) => {
      if (reduce.matches || event.pointerType !== 'mouse') return;
      tracking = true;
      lastMove = performance.now();
      px = event.clientX;
      py = event.clientY;
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => {
      tracking = false;
    });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });
  reduce.addEventListener('change', () => {
    stop();
    start();
  });
  window.addEventListener('resize', () => {
    resize();
    if (reduce.matches) draw(0);
  }, { passive: true });
  resize();
  start();
}
}
