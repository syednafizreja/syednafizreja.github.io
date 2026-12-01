// Hero shell. The nodes are the ShellForm cell. The height eases from the
// gravity-only form to the seismic-aware form by dz in the file. The pointer
// orbits the model. When the pointer stops, the orbit continues on its own.
// Reduced motion draws the seismic form once, from the resting camera.
// Block-scoped: the page scripts are bundled into one scope.

{
const canvas = document.querySelector<HTMLCanvasElement>('[data-mesh]');

type Cell = {
  n: number;
  xyz: Float64Array;
  dz: Float64Array;
  limit: number;
};

type P = { x: number; y: number; z: number };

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
  const ink = [168, 186, 198];
  const cyan = [186, 228, 238];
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
  const n = cell.n;
  const cells = (n - 1) * (n - 1);
  const skirts = 4 * (n - 1);
  const quads = cells + skirts + 4;
  const cam = new Float64Array(count * 3);
  const wz = new Float64Array(count);
  const depth = new Float64Array(quads);
  const shade = new Uint8Array(quads);
  const heat = new Uint8Array(quads);
  const pts = new Float32Array(quads * 8);
  const order = Array.from({ length: quads }, (_, i) => i);
  const LIGHTS = 8;
  const HEATS = 5;
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  const palette: string[] = [];
  for (let h = 0; h < HEATS; h++) {
    for (let L = 0; L < LIGHTS; L++) {
      const light = L / (LIGHTS - 1);
      const warm = h / (HEATS - 1);
      const cool0 = [14, 28, 38];
      const cool1 = [186, 220, 228];
      const warm0 = [58, 42, 30];
      const warm1 = [214, 168, 96];
      const r = mix(mix(cool0[0], cool1[0], light), mix(warm0[0], warm1[0], light), warm * 0.78);
      const g = mix(mix(cool0[1], cool1[1], light), mix(warm0[1], warm1[1], light), warm * 0.78);
      const b = mix(mix(cool0[2], cool1[2], light), mix(warm0[2], warm1[2], light), warm * 0.78);
      const a = 0.46 + 0.5 * light;
      palette.push(`rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a.toFixed(3)})`);
    }
  }
  const BINS = 8;
  const styles = Array.from({ length: BINS }, (_, b) => tone(b / (BINS - 1)));
  const alphas = Array.from({ length: BINS }, (_, b) => 0.28 + (0.5 * b) / (BINS - 1));
  const widths = Array.from({ length: BINS }, (_, b) => 0.7 + (0.55 * b) / (BINS - 1));
  const corners = [0, n - 1, n * (n - 1), n * n - 1];
  const FLOOR = -2.15;
  const THICK = 0.32;

  const baseYaw = 0.78;
  const basePitch = 1.08;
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
  let tracking = false;
  let lastMove = -Infinity;
  let pointerX = 0.5;
  let pointerY = 0.42;
  let panX = 0;
  let panY = 0;

  const project = (x: number, y: number, z: number, yawNow: number, pitchNow: number): P => {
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
    const idle = coarse.matches || !tracking || now - lastMove > 700;
    if (!reduce.matches && idle) {
      yawT = baseYaw + Math.sin(now * 0.00042) * 0.52 + Math.sin(now * 0.00011) * 0.16;
      pitchT = basePitch + Math.sin(now * 0.00017) * 0.07;
    }
    const k = idle ? 0.045 : 0.16;
    yaw += (yawT - yaw) * k;
    pitch += (pitchT - pitch) * k;
    const panXT = idle ? 0 : (pointerX - 0.5) * Math.min(36, w * 0.05);
    const panYT = idle ? 0 : (pointerY - 0.5) * Math.min(18, h * 0.03);
    panX += (panXT - panX) * 0.08;
    panY += (panYT - panY) * 0.08;

    const aim = idle ? Math.sin(now * 0.00031) : pointerX - 0.5;
    const lift = idle ? Math.cos(now * 0.00022) : 0.5 - pointerY;
    let lx = 0.48 + aim * 0.9;
    let ly = 0.82 + lift * 0.28;
    let lz = -0.38;
    const llen = Math.hypot(lx, ly, lz) || 1;
    lx /= llen;
    ly /= llen;
    lz /= llen;

    const s = amount(now);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let meanZ = 0;
    for (let i = 0; i < count; i++) {
      const z = cell.xyz[3 * i + 2] - (1 - s) * cell.dz[i];
      wz[i] = z;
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
    for (const corner of corners) {
      const foot = project(cell.xyz[3 * corner], cell.xyz[3 * corner + 1], FLOOR, yaw, pitch);
      if (foot.x < minX) minX = foot.x;
      if (foot.x > maxX) maxX = foot.x;
      if (foot.y < minY) minY = foot.y;
      if (foot.y > maxY) maxY = foot.y;
    }
    meanZ /= count;
    const pad = Math.max(16, Math.min(w, h) * 0.05);
    const scale = Math.min((w - pad * 2) / Math.max(maxX - minX, 1e-6), (h - pad * 2) / Math.max(maxY - minY, 1e-6));
    const contentW = (maxX - minX) * scale;
    const contentH = (maxY - minY) * scale;
    const ox = (w - contentW) / 2 - minX * scale + panX;
    const oy = (h + contentH) / 2 + minY * scale + panY;
    const sx = (i: number) => ox + cam[3 * i] * scale;
    const sy = (i: number) => oy - cam[3 * i + 1] * scale;
    const screen = (p: P) => ({ x: ox + p.x * scale, y: oy - p.y * scale, z: p.z });

    const lambert = (a: P, b: P, c: P) => {
      const ux = b.x - a.x;
      const uy = b.y - a.y;
      const uz = b.z - a.z;
      const vx = c.x - a.x;
      const vy = c.y - a.y;
      const vz = c.z - a.z;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      const nd = Math.abs((nx * lx + ny * ly + nz * lz) / len);
      return Math.max(0, Math.min(1, 0.16 + 0.84 * nd));
    };
    const bin = (light: number, warm: number) => {
      const L = Math.min(LIGHTS - 1, Math.round(light * (LIGHTS - 1)));
      const H = Math.min(HEATS - 1, Math.round(Math.max(0, Math.min(1, warm)) * (HEATS - 1)));
      return { L, H };
    };
    let q = 0;
    const push = (a: P, b: P, c: P, d: P, warm: number) => {
      const sa = screen(a);
      const sb = screen(b);
      const sc = screen(c);
      const sd = screen(d);
      depth[q] = (a.z + b.z + c.z + d.z) * 0.25;
      const face = bin(lambert(a, b, d), warm);
      shade[q] = face.L;
      heat[q] = face.H;
      const o = q * 8;
      pts[o] = sa.x;
      pts[o + 1] = sa.y;
      pts[o + 2] = sb.x;
      pts[o + 3] = sb.y;
      pts[o + 4] = sc.x;
      pts[o + 5] = sc.y;
      pts[o + 6] = sd.x;
      pts[o + 7] = sd.y;
      q += 1;
    };

    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = j * n + i;
        const b = a + 1;
        const d = a + n;
        const c = d + 1;
        const pa = { x: cam[3 * a], y: cam[3 * a + 1], z: cam[3 * a + 2] };
        const pb = { x: cam[3 * b], y: cam[3 * b + 1], z: cam[3 * b + 2] };
        const pc = { x: cam[3 * c], y: cam[3 * c + 1], z: cam[3 * c + 2] };
        const pd = { x: cam[3 * d], y: cam[3 * d + 1], z: cam[3 * d + 2] };
        const warm = (Math.abs(cell.dz[a]) + Math.abs(cell.dz[b]) + Math.abs(cell.dz[c]) + Math.abs(cell.dz[d])) / (4 * cell.limit);
        push(pa, pb, pc, pd, warm);
      }
    }
    const skirt = (a: number, b: number) => {
      const topA = project(cell.xyz[3 * a], cell.xyz[3 * a + 1], wz[a], yaw, pitch);
      const topB = project(cell.xyz[3 * b], cell.xyz[3 * b + 1], wz[b], yaw, pitch);
      const botA = project(cell.xyz[3 * a], cell.xyz[3 * a + 1], wz[a] - THICK, yaw, pitch);
      const botB = project(cell.xyz[3 * b], cell.xyz[3 * b + 1], wz[b] - THICK, yaw, pitch);
      push(topA, topB, botB, botA, 0);
    };
    for (let i = 0; i < n - 1; i++) {
      skirt(i, i + 1);
      skirt((n - 1) * n + i, (n - 1) * n + i + 1);
      skirt(i * n, (i + 1) * n);
      skirt(i * n + (n - 1), (i + 1) * n + (n - 1));
    }
    for (const corner of corners) {
      const x = cell.xyz[3 * corner];
      const y = cell.xyz[3 * corner + 1];
      const f = 0.42;
      const a = project(x - f, y - f, FLOOR, yaw, pitch);
      const b = project(x + f, y - f, FLOOR, yaw, pitch);
      const c = project(x + f, y + f, FLOOR, yaw, pitch);
      const d = project(x - f, y + f, FLOOR, yaw, pitch);
      push(a, b, c, d, 0.15);
    }

    order.sort((a, b) => depth[b] - depth[a]);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    let glowX = 0;
    let glowY = 0;
    for (let i = 0; i < count; i++) {
      glowX += sx(i);
      glowY += sy(i);
    }
    glowX /= count;
    glowY /= count;
    const glow = ctx.createRadialGradient(glowX, glowY, 10, glowX, glowY, Math.max(w, h) * 0.48);
    glow.addColorStop(0, 'rgba(103, 213, 245, 0.14)');
    glow.addColorStop(0.45, 'rgba(40, 80, 110, 0.04)');
    glow.addColorStop(1, 'rgba(103, 213, 245, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(168, 196, 214, 0.16)';
    ctx.beginPath();
    const span = 13;
    const step = 3.25;
    for (let g = -span; g <= span + 1e-6; g += step) {
      const a = screen(project(-span, g, FLOOR, yaw, pitch));
      const b = screen(project(span, g, FLOOR, yaw, pitch));
      const c = screen(project(g, -span, FLOOR, yaw, pitch));
      const d = screen(project(g, span, FLOOR, yaw, pitch));
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(d.x, d.y);
    }
    ctx.stroke();

    const feet = corners.map((corner) => screen(project(cell.xyz[3 * corner], cell.xyz[3 * corner + 1], FLOOR, yaw, pitch)));
    const fx = feet.reduce((sum, p) => sum + p.x, 0) / feet.length;
    const fy = feet.reduce((sum, p) => sum + p.y, 0) / feet.length;
    const shadow = ctx.createRadialGradient(fx, fy, 8, fx, fy, Math.min(w, h) * 0.34);
    shadow.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
    shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(fx, fy, Math.min(w, h) * 0.32, Math.min(w, h) * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();

    for (let k = 0; k < q; k++) {
      const f = order[k];
      const o = f * 8;
      ctx.beginPath();
      ctx.moveTo(pts[o], pts[o + 1]);
      ctx.lineTo(pts[o + 2], pts[o + 3]);
      ctx.lineTo(pts[o + 4], pts[o + 5]);
      ctx.lineTo(pts[o + 6], pts[o + 7]);
      ctx.closePath();
      ctx.fillStyle = palette[heat[f] * LIGHTS + shade[f]];
      ctx.fill();
    }

    const far: Path2D[] = Array.from({ length: BINS }, () => new Path2D());
    const near: Path2D[] = Array.from({ length: BINS }, () => new Path2D());
    const add = (a: number, b: number) => {
      const t = Math.min(1, (Math.abs(cell.dz[a]) + Math.abs(cell.dz[b])) / (2 * cell.limit));
      const rib = Math.min(BINS - 1, Math.round(t * (BINS - 1)));
      const band = cam[3 * a + 2] + cam[3 * b + 2] > meanZ * 2 ? far : near;
      const path = band[rib];
      path.moveTo(sx(a), sy(a));
      path.lineTo(sx(b), sy(b));
    };
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n - 1; i++) add(j * n + i, j * n + i + 1);
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n - 1; j++) add(j * n + i, (j + 1) * n + i);
    }
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const band of [far, near]) {
      for (let rib = 0; rib < BINS; rib++) {
        ctx.globalAlpha = alphas[rib];
        ctx.lineWidth = widths[rib];
        ctx.strokeStyle = styles[rib];
        ctx.stroke(band[rib]);
      }
    }
    ctx.globalAlpha = 1;

    ctx.beginPath();
    ctx.lineWidth = 1.35;
    ctx.strokeStyle = 'rgba(226, 240, 244, 0.88)';
    const edge = (a: number, b: number) => {
      ctx.moveTo(sx(a), sy(a));
      ctx.lineTo(sx(b), sy(b));
    };
    for (let i = 0; i < n - 1; i++) {
      edge(i, i + 1);
      edge((n - 1) * n + i, (n - 1) * n + i + 1);
      edge(i * n, (i + 1) * n);
      edge(i * n + (n - 1), (i + 1) * n + (n - 1));
    }
    ctx.stroke();

    ctx.lineWidth = 1.7;
    ctx.strokeStyle = 'rgba(217, 176, 112, 0.9)';
    ctx.beginPath();
    for (let i = 0; i < corners.length; i++) {
      const corner = corners[i];
      const foot = feet[i];
      ctx.moveTo(sx(corner), sy(corner));
      ctx.lineTo(foot.x, foot.y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(186, 206, 216, 0.9)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (const corner of corners) {
      const x = sx(corner);
      const y = sy(corner);
      ctx.moveTo(x - 4.5, y);
      ctx.lineTo(x + 4.5, y);
      ctx.moveTo(x, y - 4.5);
      ctx.lineTo(x, y + 4.5);
    }
    ctx.stroke();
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

  if (!coarse.matches) {
    window.addEventListener('pointermove', (event) => {
      if (reduce.matches || event.pointerType !== 'mouse') return;
      tracking = true;
      lastMove = performance.now();
      pointerX = event.clientX / Math.max(window.innerWidth, 1);
      pointerY = event.clientY / Math.max(window.innerHeight, 1);
      yawT = baseYaw + (pointerX - 0.5) * 0.95;
      pitchT = basePitch + (pointerY - 0.5) * 0.28;
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => {
      tracking = false;
    });
  }
  const hero = canvas.closest('.hero') ?? canvas;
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
    tracking = false;
    yawT = baseYaw;
    pitchT = basePitch;
    stop();
    start();
  });
  resize();
  start();
}
}
