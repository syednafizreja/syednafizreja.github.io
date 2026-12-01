// ShellForm cell on the hero. The mesh eases from the gravity-only form to
// the seismic-aware form by the height change stored in the file. The loop
// stops when the hero leaves the screen. Reduced motion draws the seismic
// form once.

const canvas = document.querySelector<HTMLCanvasElement>('[data-mesh]');

type Cell = {
  n: number;
  xyz: Float64Array;
  dz: Float64Array;
  limit: number;
};

function readNumbers(value: unknown, length: number): Float64Array | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    const v = value[i];
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    out[i] = v;
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseCell(raw: unknown): Cell | null {
  if (!isRecord(raw)) return null;
  const n = raw.n;
  const limitMm = raw.dz_limit_mm;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 2) return null;
  if (typeof limitMm !== 'number' || !Number.isFinite(limitMm) || limitMm <= 0) return null;
  const count = n * n;
  const xyz = readNumbers(raw.nodes, count * 3);
  const dzMm = readNumbers(raw.dz_mm, count);
  if (!xyz || !dzMm) return null;
  const dz = new Float64Array(count);
  for (let i = 0; i < count; i++) dz[i] = dzMm[i] / 1000;
  return { n, xyz, dz, limit: limitMm / 1000 };
}

function tone(t: number): string {
  const ink = [148, 160, 178];
  const cyan = [103, 213, 245];
  const brass = [217, 164, 91];
  const u = t < 0.5 ? t * 2 : (t - 0.5) * 2;
  const a = t < 0.5 ? ink : cyan;
  const b = t < 0.5 ? cyan : brass;
  const r = Math.round(a[0] + (b[0] - a[0]) * u);
  const g = Math.round(a[1] + (b[1] - a[1]) * u);
  const bl = Math.round(a[2] + (b[2] - a[2]) * u);
  return `rgb(${r} ${g} ${bl})`;
}

if (canvas) {
  const surface = canvas;
  void boot(surface);
}

async function boot(canvas: HTMLCanvasElement) {
  let loaded: unknown;
  try {
    const mod: unknown = await import('../assets/models/shellform-cell.json');
    loaded = isRecord(mod) && 'default' in mod ? mod.default : mod;
  } catch {
    return;
  }
  const cell = parseCell(loaded);
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!cell || !ctx) return;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const coarse = matchMedia('(hover: none), (pointer: coarse)');
  const count = cell.n * cell.n;
  const cam = new Float64Array(count * 3);
  const BINS = 8;
  const styles = Array.from({ length: BINS }, (_, b) => tone(b / (BINS - 1)));
  const alphas = Array.from({ length: BINS }, (_, b) => 0.42 + (0.54 * b) / (BINS - 1));
  const widths = Array.from({ length: BINS }, (_, b) => 1 + (0.85 * b) / (BINS - 1));

  const baseYaw = 0.62;
  const basePitch = 1.32;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let yaw = baseYaw;
  let pitch = basePitch;
  let yawT = baseYaw;
  let pitchT = basePitch;
  let seen = true;
  let raf = 0;
  let running = false;

  const project = (x: number, y: number, z: number, yawNow: number, pitchNow: number) => {
    const cy = Math.cos(yawNow);
    const sy = Math.sin(yawNow);
    const cp = Math.cos(pitchNow);
    const sp = Math.sin(pitchNow);
    const xr = x * cy - y * sy;
    const yr = x * sy + y * cy;
    return { x: xr, y: z * sp - yr * cp, z: yr * sp + z * cp };
  };

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    w = rect.width;
    h = rect.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(h * dpr));
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
  };

  const amount = (now: number) => {
    if (reduce.matches) return 1;
    const p = (now % 9000) / 9000;
    const tri = p < 0.5 ? p * 2 : 2 - p * 2;
    return tri * tri * (3 - 2 * tri);
  };

  const draw = (now: number) => {
    if (!w || !h) return;
    if (coarse.matches && !reduce.matches) {
      yawT = baseYaw + Math.sin(now * 0.00022) * 0.2;
      pitchT = basePitch;
    }
    const k = 0.08;
    yaw += (yawT - yaw) * k;
    pitch += (pitchT - pitch) * k;
    const s = amount(now);

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let meanZ = 0;
    for (let i = 0; i < count; i++) {
      const z = cell.xyz[3 * i + 2] - (1 - s) * cell.dz[i];
      const p = project(cell.xyz[3 * i], cell.xyz[3 * i + 1], z, yaw, pitch);
      cam[3 * i] = p.x;
      cam[3 * i + 1] = p.y;
      cam[3 * i + 2] = p.z;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      meanZ += p.z;
    }
    meanZ /= count;
    const pad = Math.max(18, Math.min(w, h) * 0.06);
    const scale = Math.min((w - pad * 2) / Math.max(maxX - minX, 1e-6), (h - pad * 2) / Math.max(maxY - minY, 1e-6));
    const contentW = (maxX - minX) * scale;
    const contentH = (maxY - minY) * scale;
    const ox = (w - contentW) / 2 - minX * scale;
    const oy = (h + contentH) / 2 + minY * scale;

    const sx = (i: number) => ox + cam[3 * i] * scale;
    const sy = (i: number) => oy - cam[3 * i + 1] * scale;

    const far: Path2D[] = Array.from({ length: BINS }, () => new Path2D());
    const near: Path2D[] = Array.from({ length: BINS }, () => new Path2D());
    const n = cell.n;
    const add = (a: number, b: number) => {
      const t = Math.min(1, (Math.abs(cell.dz[a]) + Math.abs(cell.dz[b])) / (2 * cell.limit));
      const bin = Math.min(BINS - 1, Math.round(t * (BINS - 1)));
      const band = cam[3 * a + 2] + cam[3 * b + 2] > meanZ * 2 ? far : near;
      const path = band[bin];
      path.moveTo(sx(a), sy(a));
      path.lineTo(sx(b), sy(b));
    };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n - 1; i++) add(j * n + i, j * n + i + 1);
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - 1; j++) add(j * n + i, (j + 1) * n + i);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const band of [far, near]) {
      for (let bin = 0; bin < BINS; bin++) {
        ctx.globalAlpha = alphas[bin];
        ctx.lineWidth = widths[bin];
        ctx.strokeStyle = styles[bin];
        ctx.stroke(band[bin]);
      }
    }

    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = 'rgb(148 160 178)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const corner of [0, n - 1, n * (n - 1), n * n - 1]) {
      const x = sx(corner);
      const y = sy(corner);
      ctx.moveTo(x - 4.5, y);
      ctx.lineTo(x + 4.5, y);
      ctx.moveTo(x, y - 4.5);
      ctx.lineTo(x, y + 4.5);
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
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
  const rest = () => {
    yawT = baseYaw;
    pitchT = basePitch;
  };
  const aim = (clientX: number, clientY: number) => {
    const rect = canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / Math.max(rect.width, 1);
    const ny = (clientY - rect.top) / Math.max(rect.height, 1);
    const cx = Math.min(1, Math.max(0, nx));
    const cy = Math.min(1, Math.max(0, ny));
    yawT = baseYaw + (cx - 0.5) * 0.4;
    pitchT = basePitch + (cy - 0.45) * 0.08;
  };

  const hero = canvas.closest('.hero') ?? canvas;
  if (!coarse.matches) {
    hero.addEventListener('pointermove', (event) => {
      if (!(event instanceof PointerEvent)) return;
      if (reduce.matches || event.pointerType === 'touch') return;
      aim(event.clientX, event.clientY);
    }, { passive: true });
    hero.addEventListener('pointerleave', rest);
  }
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      seen = entries.some((e) => e.isIntersecting);
      if (seen) start();
      else stop();
    }, { threshold: 0.02 });
    io.observe(hero);
  }
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      resize();
      if (reduce.matches) draw(0);
    });
    ro.observe(canvas);
  }
  window.addEventListener('resize', () => {
    resize();
    if (reduce.matches) draw(0);
  }, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });
  reduce.addEventListener('change', () => {
    rest();
    stop();
    start();
  });
  resize();
  start();
}
