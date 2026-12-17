import { terrainHeight, valleyCenter, valleyHalf, SEA_Y, SUMMIT, PONDS, CREEKS } from '../world/terrain';
import { ISLES } from '../world/chapter4';
import { fbm2, valueNoise2, mulberry32, smoothstep, clamp } from '../util/noise';

/**
 * 畫卷地圖：暫停時由右往左展開一幅手卷——右邊是山村，一路往左畫到竹海、崖谷、雲海與仙宗。
 * 北（−z）在左、東（+x）在上。標出走過的路（朱色虛線）、石燈（點亮的是朱紅）、目前位置（朱點）；
 * 還沒走到的章節蓋在雲裡。
 */

// 畫卷涵蓋的範圍（世界座標，公尺）
const Z_L = -488, Z_R = 196, X_T = 122, X_B = -44;
const MW = Z_R - Z_L, MH = X_T - X_B; // 684 × 166：底圖一格一公尺

const FONT = "'LXGW WenKai TC', 'DFKai-SB', 'KaiTi', serif";
const ALL_TEXT = '叩仙門尋隱雲深松下問童子言師採藥去只在此山中不知處山村古松竹海飛瀑劍冢根島鶴棲雷池天階台宗';

export interface MapLantern { x: number; z: number; lit: boolean; current: boolean; }
export interface MapState {
  player: { x: number; z: number; yaw: number };
  lanterns: MapLantern[];
  /** 走過的路：一段一段的 [x0, z0, x1, z1, …] */
  trail: number[][];
  /** 走到第幾章了（1..5）：之後的章節蓋在雲裡 */
  reached: number;
}

type Pt = { x: number; z: number };
const { i1, i2, i3, i4 } = ISLES;
// 天階：天階台 → 峰頂（仙門）
const TO_TOP = (() => { const dx = i4.x - SUMMIT.x, dz = i4.z - SUMMIT.z, l = Math.hypot(dx, dz); return { x: dx / l, z: dz / l }; })();
const STAIR_A: Pt = { x: i4.x, z: i4.z };
const STAIR_B: Pt = { x: SUMMIT.x + TO_TOP.x * (SUMMIT.r + 4), z: SUMMIT.z + TO_TOP.z * (SUMMIT.r + 4) };

function segDist(px: number, pz: number, a: Pt, b: Pt): [number, number] {
  const vx = b.x - a.x, vz = b.z - a.z;
  const t = clamp(((px - a.x) * vx + (pz - a.z) * vz) / (vx * vx + vz * vz), 0, 1);
  return [Math.hypot(px - a.x - vx * t, pz - a.z - vz * t), t];
}

/** 這個位置屬於第幾章 */
function chapterAt(x: number, z: number): number {
  if (z > -40) return 1;
  if (z > -212) return 2;
  if (Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < SUMMIT.r + 20) return 5;
  const [d, t] = segDist(x, z, STAIR_A, STAIR_B);
  if (d < 10 && t > 0.15) return 5;
  if (z > -264) return 3;
  return 4;
}

/** 雲海蓋住的程度 0..1：劍冢以北、東側的群山都在雲下，只有主峰露出來 */
function seaCover(x: number, z: number, h: number): number {
  const edge = -266 + smoothstep(16, 48, x) * 44;
  const n = (valueNoise2(x * 0.07, z * 0.07, 9) - 0.5) * 14;
  return smoothstep(edge + 7, edge - 7, z + n) * (1 - smoothstep(SEA_Y - 12, SEA_Y + 4, h));
}

interface BaseArt {
  /** 淡淡的地形暈染 */
  base: HTMLCanvasElement;
  /** 雲海的範圍（alpha） */
  sea: HTMLCanvasElement;
}

/** 底圖：地形只淡淡暈染一層（山形另外用筆畫），雲海留白 */
function* paintBase(): Generator<void, BaseArt> {
  const W = MW, H = MH, S = W + 2;
  const hf = new Float32Array(S * (H + 2));
  for (let j = 0; j < H + 2; j++) {
    const x = X_T - (j - 0.5);
    for (let i = 0; i < S; i++) hf[j * S + i] = terrainHeight(x, Z_L + (i - 0.5));
    yield;
  }
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const d = img.data;
  const sc = document.createElement('canvas');
  sc.width = W;
  sc.height = H;
  const sctx = sc.getContext('2d')!;
  const simg = sctx.createImageData(W, H);
  // 光從畫面左上方來
  const L0 = -0.5, L1 = -0.62, L2 = 0.6, ll = Math.hypot(L0, L1, L2);
  for (let j = 0; j < H; j++) {
    const x = X_T - (j + 0.5);
    for (let i = 0; i < W; i++) {
      const z = Z_L + (i + 0.5);
      const c0 = (j + 1) * S + (i + 1);
      const h = hf[c0];
      const du = (hf[c0 + 1] - hf[c0 - 1]) * 0.5, dv = (hf[c0 + S] - hf[c0 - S]) * 0.5;
      const slope = Math.hypot(du, dv);
      const lit = (-du * L0 - dv * L1 + L2) / (Math.hypot(du, dv, 1) * ll);
      const away = smoothstep(24, 92, Math.abs(x - valleyCenter(z)));
      const wash = fbm2(x * 0.035, z * 0.035, 3, 5);
      let ink = 0.03 + 0.3 * Math.pow(clamp(0.95 - lit, 0, 1), 1.4) + 0.1 * smoothstep(0.9, 2.8, slope);
      ink *= (0.75 + 0.5 * wash) * (1 - away * 0.6);
      // 雲海以北（主峰）只淡淡一層，山形另外畫
      ink *= 1 - 0.6 * smoothstep(-262, -280, z);
      ink = clamp(ink, 0, 0.6);
      // 緩坡上一層淡石綠
      const green = 0.16 * (1 - smoothstep(0.2, 0.9, slope)) * (1 - away * 0.6);
      let r = 241 + (126 - 241) * green, g = 233 + (150 - 233) * green, b = 216 + (122 - 216) * green;
      r += (30 - r) * ink;
      g += (29 - g) * ink;
      b += (27 - b) * ink;
      const sea = seaCover(x, z, h);
      const o = (j * W + i) * 4;
      if (sea > 0) {
        const cl = 0.04 + 0.08 * fbm2(x * 0.018, z * 0.03, 4, 21);
        r += (245 - 80 * cl - r) * sea;
        g += (242 - 74 * cl - g) * sea;
        b += (234 - 60 * cl - b) * sea;
        simg.data[o + 3] = sea * 255;
      }
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
      d[o + 3] = 255;
    }
    yield;
  }
  ctx.putImageData(img, 0, 0);
  sctx.putImageData(simg, 0, 0);
  return { base: c, sea: sc };
}

// 山路大約的高度（照石燈的高度內插）：用來判斷兩旁的山有多高
const PATH_Y: [number, number][] = [[169, 2], [95, 4], [43, 17], [-13, 21], [-95, 33], [-166, 34], [-190, 37], [-205, 55], [-240, 61], [-258, 72], [-282, 91], [-300, SEA_Y]];
function pathY(z: number): number {
  if (z >= PATH_Y[0][0]) return PATH_Y[0][1];
  for (let i = 1; i < PATH_Y.length; i++) {
    const [z1, y1] = PATH_Y[i], [z0, y0] = PATH_Y[i - 1];
    if (z >= z1) return y0 + ((y1 - y0) * (z0 - z)) / (z0 - z1);
  }
  return SEA_Y;
}

interface Peak { x: number; z: number; w: number; h: number; dir: number; fade: number; seed: number; }
/** 山形：沿山路兩旁排開的一座座山（古地圖的畫法：山尖朝外，路兩邊的山各自背對山路） */
function placePeaks(): Peak[] {
  const out: Peak[] = [];
  const rnd = mulberry32(2024);
  for (let z = Z_L + 6; z < Z_R + 4; z += 15) {
    for (let x = X_B + 2; x < X_T + 10; x += 12) {
      const px = x + (rnd() - 0.5) * 8, pz = z + (rnd() - 0.5) * 9;
      const seed = Math.floor(rnd() * 1e6);
      const h = terrainHeight(px, pz);
      if (seaCover(px, pz, h) > 0.35) continue;
      const vc = valleyCenter(pz);
      if (pz < 97 && pz > -290 && Math.abs(px - vc) < valleyHalf(pz) + 3) continue;
      if (Math.hypot(px - SUMMIT.x, pz - SUMMIT.z) < SUMMIT.r + 6) continue;
      const rel = h - pathY(pz);
      if (rel < 10) continue;
      const k = clamp((rel - 10) / 110, 0, 1);
      out.push({ x: px, z: pz, w: 6.5 + 7 * k, h: 5 + 13 * k, dir: px >= vc ? 1 : -1, fade: smoothstep(30, 105, Math.abs(px - vc)), seed });
    }
  }
  // 路的上方（東）由遠而近畫、下方（西）也由遠而近畫，近山蓋住遠山
  return [...out.filter((p) => p.dir < 0).sort((a, b) => a.x - b.x), ...out.filter((p) => p.dir > 0).sort((a, b) => b.x - a.x)];
}

const mix = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);
/** 一座山：青綠設色，墨線勾邊，兩三筆皴 */
function peak(ctx: CanvasRenderingContext2D, X: number, Y: number, w: number, h: number, dir: number, fade: number, seed: number, lw: number) {
  const rnd = mulberry32(seed);
  const P = (u: number, v: number): [number, number] => [X + u * w, Y - dir * v * h];
  const pts: [number, number][] = [
    P(-1, 0), P(-0.66, 0.38 + rnd() * 0.14), P(-0.42, 0.33 + rnd() * 0.08),
    P(-0.1 + (rnd() - 0.5) * 0.2, 1), P(0.3, 0.6 + rnd() * 0.15), P(0.52, 0.45 + rnd() * 0.1), P(1, 0),
  ];
  const outline = () => {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const last = i === pts.length - 2;
      ctx.quadraticCurveTo(pts[i][0], pts[i][1], last ? pts[i + 1][0] : (pts[i][0] + pts[i + 1][0]) / 2, last ? pts[i + 1][1] : (pts[i][1] + pts[i + 1][1]) / 2);
    }
  };
  const a = 1 - fade * 0.4;
  const g = ctx.createLinearGradient(0, Y - dir * h, 0, Y);
  g.addColorStop(0, `rgba(${mix(66, 132, fade)},${mix(110, 156, fade)},${mix(116, 156, fade)},${a})`);
  g.addColorStop(0.5, `rgba(${mix(124, 166, fade)},${mix(150, 172, fade)},${mix(122, 150, fade)},${a})`);
  g.addColorStop(1, `rgba(232,224,198,${a * 0.85})`);
  ctx.fillStyle = g;
  ctx.beginPath();
  outline();
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = `rgba(30,29,27,${0.82 - fade * 0.4})`;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.beginPath();
  outline();
  ctx.stroke();
  // 皴：從山頭往山腳的兩筆
  ctx.lineWidth = lw * 0.65;
  const [ax, ay] = pts[3];
  for (let i = 0; i < 2; i++) {
    const u = 0.12 + i * 0.28 + rnd() * 0.1;
    ctx.beginPath();
    ctx.moveTo(ax + u * w * 0.25, ay + dir * h * 0.18);
    ctx.quadraticCurveTo(ax + u * w * 0.85, ay + dir * h * 0.45, ax + u * w * 1.05, ay + dir * h * 0.82);
    ctx.stroke();
  }
}

interface Layout {
  k: number; dpr: number; CW: number; CH: number;
  /** 軸頭伸出的高度、上下綾邊 */
  e: number; bw: number;
  rollerW: number; headW: number; sep: number; stave: number;
  /** 畫心的位置與大小 */
  px: number; py: number; pw: number; ph: number;
}
function layout(): Layout {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const availW = Math.min(window.innerWidth - 32, 1260);
  const availH = Math.max(110, window.innerHeight - 240);
  const k = Math.max(0.3, Math.min(availW / 793, availH / 214));
  const rollerW = Math.max(8, Math.round(18 * k)), stave = Math.max(4, Math.round(6 * k)), sep = Math.max(3, Math.round(5 * k));
  const headW = Math.round(80 * k), e = Math.max(5, Math.round(10 * k)), bw = Math.max(6, Math.round(14 * k));
  const pw = MW * k, ph = MH * k;
  return {
    k, dpr, e, bw, rollerW, headW, sep, stave, px: rollerW, py: e + bw, pw, ph,
    CW: Math.ceil(rollerW + pw + sep + headW + stave), CH: Math.ceil(ph + 2 * bw + 2 * e),
  };
}

const ease = (t: number) => 1 - Math.pow(1 - t, 3);

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 直書：一個字一個字往下排 */
function vtext(ctx: CanvasRenderingContext2D, s: string, X: number, Y: number, size: number, color: string, halo = true, weight = 400) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  [...s].forEach((ch, i) => {
    const y = Y + size * (0.55 + i * 1.12);
    if (halo) {
      ctx.strokeStyle = 'rgba(243,236,222,0.9)';
      ctx.lineWidth = Math.max(2, size * 0.28);
      ctx.strokeText(ch, X, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(ch, X, y);
  });
}

function seal(ctx: CanvasRenderingContext2D, X: number, Y: number, s: number, text: string) {
  ctx.fillStyle = 'rgba(190,48,40,0.9)';
  roundRect(ctx, X, Y, s, s, s * 0.1);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245,236,220,0.75)';
  ctx.lineWidth = Math.max(0.8, s * 0.04);
  roundRect(ctx, X + s * 0.1, Y + s * 0.1, s * 0.8, s * 0.8, s * 0.05);
  ctx.stroke();
  ctx.fillStyle = 'rgba(248,240,226,0.96)';
  ctx.font = `700 ${s * 0.36}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [...text].forEach((ch, i) => ctx.fillText(ch, X + s / 2, Y + s * (0.3 + i * 0.4)));
}

/** 祥雲：一個往內捲的雲頭加一條雲尾 */
function curl(ctx: CanvasRenderingContext2D, X: number, Y: number, s: number, dir: number) {
  ctx.beginPath();
  for (let i = 0; i <= 36; i++) {
    const t = i / 36;
    const a = dir * t * Math.PI * 2.4 - Math.PI / 2;
    const r = s * (1 - t * 0.78);
    const px = X + Math.cos(a) * r, py = Y + Math.sin(a) * r * 0.75;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(X, Y - s * 0.75);
  ctx.bezierCurveTo(X - dir * s * 1.2, Y - s * 0.9, X - dir * s * 1.6, Y - s * 0.2, X - dir * s * 2.8, Y - s * 0.4);
  ctx.stroke();
}

export class ScrollMap {
  private art: BaseArt | null = null;
  private peaks: Peak[] | null = null;
  private grain: HTMLCanvasElement | null = null;
  private staticLayer: HTMLCanvasElement | null = null;
  private staticKey = '';
  private full = document.createElement('canvas');
  private L: Layout = layout();
  private state: MapState | null = null;
  private t0 = 0;
  private raf = 0;
  private fontsReady = false;

  constructor(private canvas: HTMLCanvasElement, private storm: [number, number, number][]) {
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    fonts?.load(`20px ${FONT}`, ALL_TEXT).then(() => fonts.load(`700 20px ${FONT}`, ALL_TEXT)).then(() => {
      this.fontsReady = true;
      if (this.state) this.compose();
    }).catch(() => { /* 字型載不到就用系統字 */ });
    window.addEventListener('resize', () => { if (this.state) { this.compose(); this.t0 = -1e9; } });
  }

  private gen: Generator<void, BaseArt> | null = null;
  /** 趁每一格的空檔一點一點算底圖（每格最多 ms 毫秒），打開畫卷時就不必等 */
  idle(ms = 3) {
    if (this.art) return;
    this.gen ??= paintBase();
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      const r = this.gen.next();
      if (r.done) { this.art = r.value; this.gen = null; return; }
    }
  }
  /** 底圖還沒算完就一口氣算完 */
  prepare() {
    if (!this.art) {
      this.gen ??= paintBase();
      for (;;) {
        const r = this.gen.next();
        if (r.done) { this.art = r.value; this.gen = null; break; }
      }
    }
    this.peaks ??= placePeaks();
  }

  open(s: MapState) {
    this.state = s;
    this.compose();
    this.t0 = performance.now();
    cancelAnimationFrame(this.raf);
    const loop = () => {
      this.frame();
      this.raf = requestAnimationFrame(loop);
    };
    loop();
  }

  close() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.state = null;
  }

  private X(z: number) { return this.L.px + (z - Z_L) * this.L.k; }
  private Y(x: number) { return this.L.py + (X_T - x) * this.L.k; }

  private compose() {
    const s = this.state!;
    const L = (this.L = layout());
    const c = this.canvas;
    c.style.width = `${L.CW}px`;
    c.style.height = `${L.CH}px`;
    c.width = Math.round(L.CW * L.dpr);
    c.height = Math.round(L.CH * L.dpr);
    const key = `${L.CW}x${L.CH}@${L.dpr}|${s.reached}|${this.fontsReady}`;
    if (key !== this.staticKey || !this.staticLayer) {
      this.staticLayer = this.drawStatic(L, s.reached);
      this.staticKey = key;
    }
    this.full.width = c.width;
    this.full.height = c.height;
    const ctx = this.full.getContext('2d')!;
    ctx.drawImage(this.staticLayer, 0, 0);
    ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.px, L.py, L.pw, L.ph);
    ctx.clip();
    this.drawTrail(ctx, s);
    this.drawLanterns(ctx, s);
    ctx.restore();
  }

  /** 每一格：展開的動畫、目前位置的朱點一明一暗 */
  private frame() {
    const s = this.state;
    if (!s) return;
    const L = this.L;
    const ctx = this.canvas.getContext('2d')!;
    const t = (performance.now() - this.t0) / 1000;
    const p = ease(clamp(t / 1.1, 0, 1));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    const rw = L.rollerW * (1 + 0.9 * (1 - p));
    const xr = (L.px + L.pw - L.rollerW * 0.6) * (1 - p);
    const sx = xr + rw * 0.5;
    const sw = L.CW - sx;
    if (sw > 0) ctx.drawImage(this.full, sx * L.dpr, 0, sw * L.dpr, L.CH * L.dpr, sx, 0, sw, L.CH);
    // 所在之處
    const X = this.X(s.player.z), Y = this.Y(s.player.x);
    if (X > xr + rw && X > L.px && X < L.px + L.pw) this.drawPlayer(ctx, X, Y, s.player.yaw, t);
    this.drawRoller(ctx, xr, rw);
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, X: number, Y: number, yaw: number, t: number) {
    const k = Math.max(0.8, this.L.k);
    const ph = (t * 0.7) % 1;
    ctx.strokeStyle = `rgba(200,53,46,${0.55 * (1 - ph)})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(X, Y, 4 * k + 9 * k * ph, 0, Math.PI * 2);
    ctx.stroke();
    // 朝向：世界的 (sin yaw, cos yaw) 在畫面上是 (cos yaw, −sin yaw)；水滴形，尖端指向前方
    const phi = Math.atan2(-Math.sin(yaw), Math.cos(yaw));
    const r = 3.6 * k, tip = r * 2.3, a = Math.acos(r / tip);
    ctx.fillStyle = 'rgba(200,53,46,0.96)';
    ctx.strokeStyle = 'rgba(250,244,232,0.95)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(X + Math.cos(phi) * tip, Y + Math.sin(phi) * tip);
    ctx.lineTo(X + Math.cos(phi + a) * r, Y + Math.sin(phi + a) * r);
    ctx.arc(X, Y, r, phi + a, phi - a + Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(250,244,232,0.95)';
    ctx.beginPath();
    ctx.arc(X, Y, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 捲著的畫軸：紙卷＋上下軸頭 */
  private drawRoller(ctx: CanvasRenderingContext2D, x: number, w: number) {
    const L = this.L;
    const g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, '#7d6a48');
    g.addColorStop(0.3, '#e6d6b4');
    g.addColorStop(0.55, '#d6c197');
    g.addColorStop(1, '#6f5d3e');
    ctx.fillStyle = g;
    ctx.fillRect(x, L.e - 1, w, L.CH - 2 * L.e + 2);
    ctx.strokeStyle = 'rgba(60,45,25,0.45)';
    ctx.lineWidth = 1;
    for (const f of [0.25, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(x + w * f, L.e);
      ctx.lineTo(x + w * f, L.CH - L.e);
      ctx.stroke();
    }
    // 軸頭（白玉）
    const kw = Math.max(6, L.rollerW * 0.66), kx = x + (w - kw) / 2;
    const kg = ctx.createLinearGradient(kx, 0, kx + kw, 0);
    kg.addColorStop(0, '#77715f');
    kg.addColorStop(0.4, '#f3efe3');
    kg.addColorStop(1, '#8e8774');
    ctx.fillStyle = kg;
    roundRect(ctx, kx, 0, kw, L.e + 2, Math.min(3, kw * 0.3));
    ctx.fill();
    roundRect(ctx, kx, L.CH - L.e - 2, kw, L.e + 2, Math.min(3, kw * 0.3));
    ctx.fill();
  }

  private drawStatic(L: Layout, reached: number): HTMLCanvasElement {
    this.prepare();
    const c = document.createElement('canvas');
    c.width = Math.round(L.CW * L.dpr);
    c.height = Math.round(L.CH * L.dpr);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(L.dpr, 0, 0, L.dpr, 0, 0);
    this.drawMount(ctx, L);
    ctx.save();
    ctx.beginPath();
    ctx.rect(L.px, L.py, L.pw, L.ph);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.art!.base, L.px, L.py, L.pw, L.ph);
    this.drawSeaClouds(ctx, L);
    this.drawCorridor(ctx);
    this.drawWater(ctx);
    const lw = Math.max(0.8, 0.95 * L.k);
    for (const p of this.peaks!) peak(ctx, this.X(p.z), this.Y(p.x), p.w * L.k, p.h * L.k, p.dir, p.fade, p.seed, lw);
    this.drawStorm(ctx);
    this.drawGale(ctx);
    this.drawIslands(ctx);
    this.drawSummit(ctx);
    this.drawLand(ctx);
    this.drawLabels(ctx, reached);
    this.drawFog(ctx, L, reached);
    // 紙紋與四邊的舊色
    if (!this.grain) this.grain = makeGrain();
    const pat = ctx.createPattern(this.grain, 'repeat');
    if (pat) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = pat;
      ctx.fillRect(L.px, L.py, L.pw, L.ph);
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const [y0, y1] of [[L.py, L.py + L.ph * 0.18], [L.py + L.ph, L.py + L.ph * 0.82]]) {
      const g = ctx.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, 'rgba(150,120,70,0.16)');
      g.addColorStop(1, 'rgba(150,120,70,0)');
      ctx.fillStyle = g;
      ctx.fillRect(L.px, Math.min(y0, y1), L.pw, Math.abs(y1 - y0));
    }
    // 落款的印
    const ss = Math.max(12, 15 * L.k);
    seal(ctx, L.px + 7 * L.k, L.py + L.ph - ss - 7 * L.k, ss, '雲深');
    ctx.restore();
    ctx.strokeStyle = 'rgba(70,50,25,0.6)';
    ctx.lineWidth = 1;
    ctx.strokeRect(L.px + 0.5, L.py + 0.5, L.pw - 1, L.ph - 1);
    return c;
  }

  /** 裱褙：上下綾邊、隔水、引首（題字與印）、天杆 */
  private drawMount(ctx: CanvasRenderingContext2D, L: Layout) {
    const top = L.e, BH = L.CH - 2 * L.e;
    const x0 = L.rollerW * 0.5, x1 = L.CW - L.stave;
    const g = ctx.createLinearGradient(0, top, 0, top + BH);
    g.addColorStop(0, '#b9a273');
    g.addColorStop(0.5, '#d4c29b');
    g.addColorStop(1, '#b49d70');
    ctx.fillStyle = g;
    ctx.fillRect(x0, top, x1 - x0, BH);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, top, x1 - x0, BH);
    ctx.clip();
    ctx.strokeStyle = 'rgba(110,85,45,0.09)';
    ctx.lineWidth = 1;
    for (let x = x0 - BH; x < x1; x += 4) {
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x + BH, top + BH);
      ctx.stroke();
    }
    ctx.restore();
    // 隔水（青綾）與引首
    const sx = L.px + L.pw, hx = sx + L.sep;
    ctx.fillStyle = '#93a69c';
    ctx.fillRect(sx, L.py, L.sep, L.ph);
    ctx.fillStyle = '#ede2c6';
    ctx.fillRect(hx, L.py, L.headW, L.ph);
    ctx.strokeStyle = 'rgba(70,50,25,0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(hx + 0.5, L.py + 0.5, L.headW - 1, L.ph - 1);
    const fs = Math.min(L.headW * 0.36, L.ph * 0.2);
    vtext(ctx, '叩仙門', hx + L.headW / 2, L.py + L.ph * 0.1, fs, 'rgba(30,29,27,0.92)', false, 700);
    const ss = Math.max(12, L.headW * 0.26);
    seal(ctx, hx + (L.headW - ss) / 2, L.py + L.ph * 0.1 + fs * 3.55, ss, '尋隱');
    // 天杆
    const sg = ctx.createLinearGradient(x1, 0, L.CW, 0);
    sg.addColorStop(0, '#3e2c1d');
    sg.addColorStop(0.5, '#7a5a3c');
    sg.addColorStop(1, '#35251a');
    ctx.fillStyle = sg;
    roundRect(ctx, x1, top - 2, L.stave, BH + 4, Math.min(3, L.stave / 2));
    ctx.fill();
  }

  /** 雲海：一道道淡青的流雲紋 */
  private drawSeaClouds(ctx: CanvasRenderingContext2D, L: Layout) {
    const f = document.createElement('canvas');
    f.width = Math.ceil(L.pw * L.dpr);
    f.height = Math.ceil(L.ph * L.dpr);
    const fctx = f.getContext('2d')!;
    fctx.scale(L.dpr, L.dpr);
    fctx.strokeStyle = 'rgba(78,116,130,0.32)';
    fctx.lineWidth = Math.max(0.7, 0.85 * L.k);
    fctx.lineCap = 'round';
    const rnd = mulberry32(31);
    const gap = 7.5 * Math.max(0.7, L.k), wl = 22 * Math.max(0.7, L.k), amp = 1.4 * Math.max(0.7, L.k);
    for (let y = gap * 0.5; y < L.ph; y += gap) {
      let x = -rnd() * 40;
      while (x < L.pw) {
        const len = 30 + rnd() * 70, ph = rnd() * 6;
        fctx.beginPath();
        for (let t = 0; t <= len; t += 3) {
          const yy = y + Math.sin((x + t) / wl * Math.PI * 2 + ph) * amp;
          if (t === 0) fctx.moveTo(x + t, yy);
          else fctx.lineTo(x + t, yy);
        }
        fctx.stroke();
        if (rnd() < 0.3) curl(fctx, x + len + 3, y - amp, gap * 0.5, 1);
        x += len + 12 + rnd() * 30;
      }
    }
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.globalCompositeOperation = 'destination-in';
    fctx.imageSmoothingEnabled = true;
    fctx.drawImage(this.art!.sea, 0, 0, f.width, f.height);
    ctx.drawImage(f, L.px, L.py, L.pw, L.ph);
  }

  /** 山路：谷底淡淡一層赭色，兩岸墨線 */
  private drawCorridor(ctx: CanvasRenderingContext2D) {
    const k = this.L.k;
    const up: [number, number][] = [], dn: [number, number][] = [];
    for (let z = 97; z >= -270; z -= 3) {
      const vc = valleyCenter(z), half = valleyHalf(z);
      up.push([this.X(z), this.Y(vc + half)]);
      dn.push([this.X(z), this.Y(vc - half)]);
    }
    ctx.fillStyle = 'rgba(226,210,170,0.42)';
    ctx.beginPath();
    up.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let i = dn.length - 1; i >= 0; i--) ctx.lineTo(dn[i][0], dn[i][1]);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,29,27,0.5)';
    ctx.lineWidth = Math.max(0.8, 1.1 * k);
    for (const line of [up, dn]) {
      ctx.beginPath();
      line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    }
  }

  private drawWater(ctx: CanvasRenderingContext2D) {
    const k = this.L.k;
    ctx.strokeStyle = 'rgba(70,140,160,0.75)';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(1, 1.3 * k);
    for (const cr of CREEKS) {
      ctx.beginPath();
      cr.pts.forEach(([x, z], i) => (i ? ctx.lineTo(this.X(z), this.Y(x)) : ctx.moveTo(this.X(z), this.Y(x))));
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(80,150,170,0.55)';
    for (const p of PONDS) {
      ctx.beginPath();
      ctx.ellipse(this.X(p.z), this.Y(p.x), (p.r + 1.5) * k, (p.r + 1.5) * k * 0.85, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 鶴棲島的瀑布
    ctx.beginPath();
    ctx.ellipse(this.X(i2.z + 2), this.Y(i2.x + 9.5), 2.2 * k, 1.6 * k, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 雷海：一團團墨色雷雲，中間空出雲道 */
  private drawStorm(ctx: CanvasRenderingContext2D) {
    const k = this.L.k;
    for (const [x, z, r] of this.storm) {
      const X = this.X(z), Y = this.Y(x), R = r * k * 1.15;
      const g = ctx.createRadialGradient(X, Y, 0, X, Y, R);
      g.addColorStop(0, 'rgba(58,60,64,0.3)');
      g.addColorStop(0.6, 'rgba(58,60,64,0.17)');
      g.addColorStop(1, 'rgba(58,60,64,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(X, Y, R, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(30,29,27,0.32)';
    ctx.lineWidth = Math.max(0.7, 0.8 * k);
    this.storm.forEach(([x, z, r], i) => {
      const X = this.X(z), Y = this.Y(x), R = r * k;
      for (const [ox, oy, rr] of [[-0.35, -0.05, 0.45], [0.25, -0.18, 0.5]]) {
        ctx.beginPath();
        ctx.arc(X + ox * R, Y + oy * R, rr * R, Math.PI * 1.08, Math.PI * 1.92);
        ctx.stroke();
      }
      // 偶爾一道閃電
      if (i % 19 === 3) {
        ctx.save();
        ctx.strokeStyle = 'rgba(190,140,40,0.85)';
        ctx.lineWidth = Math.max(1, 1.1 * k);
        ctx.beginPath();
        ctx.moveTo(X - 0.1 * R, Y - 0.3 * R);
        ctx.lineTo(X + 0.18 * R, Y + 0.1 * R);
        ctx.lineTo(X - 0.06 * R, Y + 0.16 * R);
        ctx.lineTo(X + 0.2 * R, Y + 0.6 * R);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  /** 罡風：鶴棲島往雷池島，橫吹的風紋 */
  private drawGale(ctx: CanvasRenderingContext2D) {
    const k = this.L.k;
    const dl = Math.hypot(i3.x - i2.x, i3.z - i2.z);
    const dir = { x: (i3.x - i2.x) / dl, z: (i3.z - i2.z) / dl }, perp = { x: -dir.z, z: dir.x };
    ctx.strokeStyle = 'rgba(30,29,27,0.42)';
    ctx.lineWidth = Math.max(0.8, 0.9 * k);
    for (const t of [0.22, 0.42, 0.62, 0.82]) {
      const bx = i2.x + (i3.x - i2.x) * t, bz = i2.z + (i3.z - i2.z) * t;
      const a = { x: bx - perp.x * 15, z: bz - perp.z * 15 }, b = { x: bx + perp.x * 13, z: bz + perp.z * 13 };
      const m = { x: (a.x + b.x) / 2 + dir.x * 3, z: (a.z + b.z) / 2 + dir.z * 3 };
      ctx.beginPath();
      ctx.moveTo(this.X(a.z), this.Y(a.x));
      ctx.quadraticCurveTo(this.X(m.z), this.Y(m.x), this.X(b.z), this.Y(b.x));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(this.X(b.z) + 1.6 * k, this.Y(b.x), 1.6 * k, Math.PI, Math.PI * 2.6);
      ctx.stroke();
    }
  }

  /** 浮島：墨色岩塊，頂上一點綠、幾棵松 */
  private drawIslands(ctx: CanvasRenderingContext2D) {
    const k = this.L.k;
    Object.values(ISLES).forEach((s, idx) => {
      const X = this.X(s.z), Y = this.Y(s.x), R = s.r * k;
      const path = () => {
        ctx.beginPath();
        for (let i = 0; i <= 28; i++) {
          const a = (i / 28) * Math.PI * 2;
          const rr = R * (0.84 + 0.3 * valueNoise2(Math.cos(a) * 1.6 + idx * 5, Math.sin(a) * 1.6, 61 + idx));
          const px = X + Math.cos(a) * rr, py = Y + Math.sin(a) * rr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
      };
      ctx.save();
      ctx.translate(1.5 * k, 2 * k);
      ctx.fillStyle = 'rgba(40,40,44,0.18)';
      path();
      ctx.fill();
      ctx.restore();
      const g = ctx.createRadialGradient(X - R * 0.25, Y - R * 0.25, R * 0.1, X, Y, R * 1.1);
      g.addColorStop(0, 'rgba(150,163,132,1)');
      g.addColorStop(0.65, 'rgba(110,118,98,1)');
      g.addColorStop(1, 'rgba(50,48,44,1)');
      ctx.fillStyle = g;
      path();
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,29,27,0.85)';
      ctx.lineWidth = Math.max(1, 1.1 * k);
      ctx.stroke();
      ctx.fillStyle = 'rgba(30,36,30,0.8)';
      const rnd = mulberry32(90 + idx);
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(X + (rnd() - 0.5) * R, Y + (rnd() - 0.5) * R, 1.3 * k, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }

  /** 峰頂：仙宗廣場、殿宇、山門、結界；天階 */
  private drawSummit(ctx: CanvasRenderingContext2D) {
    const k = this.L.k;
    const X = this.X(SUMMIT.z), Y = this.Y(SUMMIT.x), R = (SUMMIT.r - 2) * k;
    // 天階
    const [ax, ay, bx, by] = [this.X(STAIR_A.z), this.Y(STAIR_A.x), this.X(STAIR_B.z), this.Y(STAIR_B.x)];
    const len = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / len, uy = (by - ay) / len;
    ctx.strokeStyle = 'rgba(30,29,27,0.5)';
    ctx.lineWidth = Math.max(0.7, 0.8 * k);
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(ax - uy * side * 2.2 * k, ay + ux * side * 2.2 * k);
      ctx.lineTo(bx - uy * side * 2.2 * k, by + ux * side * 2.2 * k);
      ctx.stroke();
    }
    for (let d = 10 * k; d < len; d += 3.2 * k) {
      const cx = ax + ux * d, cy = ay + uy * d;
      ctx.beginPath();
      ctx.moveTo(cx - uy * 2.2 * k, cy + ux * 2.2 * k);
      ctx.lineTo(cx + uy * 2.2 * k, cy - ux * 2.2 * k);
      ctx.stroke();
    }
    // 結界（天青虛線）
    ctx.save();
    ctx.setLineDash([3 * k, 2.5 * k]);
    ctx.strokeStyle = 'rgba(63,182,200,0.7)';
    ctx.lineWidth = Math.max(1, 1.1 * k);
    ctx.beginPath();
    ctx.arc(X, Y, (SUMMIT.r + 1.5) * k, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    // 廣場
    ctx.fillStyle = 'rgba(244,239,226,0.85)';
    ctx.beginPath();
    ctx.arc(X, Y, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,29,27,0.7)';
    ctx.lineWidth = Math.max(0.8, 0.9 * k);
    for (const rr of [R, R * 0.93]) {
      ctx.beginPath();
      ctx.arc(X, Y, rr, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 殿宇：從山門往裡看，正殿在前方 19 公尺，兩側各一座
    const fx = -TO_TOP.x, fz = -TO_TOP.z, rx = -fz, rz = fx;
    const P = (a: number, b: number): [number, number] => [this.X(SUMMIT.z + fz * a + rz * b), this.Y(SUMMIT.x + fx * a + rx * b)];
    for (const [a, b, s] of [[19, 0, 7.5], [4, -22, 5.5], [4, 22, 5.5]] as const) {
      const [hx, hy] = P(a, b);
      roof(ctx, hx, hy, s * k);
    }
    const [gx, gy] = P(-(SUMMIT.r - 5), 0);
    gate(ctx, gx, gy, 5 * k);
  }

  /** 山村、牌坊、古松、竹海、飛瀑、劍冢、井 */
  private drawLand(ctx: CanvasRenderingContext2D) {
    const k = this.L.k;
    for (const [x, z] of [[-15, 166], [15, 160], [-17, 141], [16, 136]]) roof(ctx, this.X(z), this.Y(x), 6.5 * k);
    gate(ctx, this.X(93.5), this.Y(0), 4.5 * k);
    pine(ctx, this.X(-21), this.Y(6), 6 * k);
    // 竹海：兩側谷壁上一叢叢的「个」字竹葉
    const rnd = mulberry32(77);
    ctx.strokeStyle = 'rgba(38,62,46,0.7)';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.8, 1 * k);
    for (let z = -50; z > -180; z -= 6) {
      for (const side of [-1, 1]) {
        if (rnd() < 0.25) continue;
        const x = valleyCenter(z) + side * (valleyHalf(z) - 4 + rnd() * 6);
        bamboo(ctx, this.X(z + (rnd() - 0.5) * 4), this.Y(x), 3.2 * k, rnd);
      }
    }
    // 飛瀑：岩台上落下的白練
    ctx.strokeStyle = 'rgba(70,140,160,0.7)';
    ctx.lineWidth = Math.max(0.8, 0.9 * k);
    for (const o of [-1.2, 0, 1.2]) {
      ctx.beginPath();
      ctx.moveTo(this.X(-199.5), this.Y(-7 + o));
      ctx.quadraticCurveTo(this.X(-202), this.Y(-7 + o + 0.6), this.X(-204.5), this.Y(-7 + o));
      ctx.stroke();
    }
    sword(ctx, this.X(-263.5), this.Y(0), 6 * k);
    // 井口（雲下的天井）
    ctx.fillStyle = 'rgba(30,29,27,0.22)';
    ctx.strokeStyle = 'rgba(30,29,27,0.6)';
    ctx.lineWidth = Math.max(0.8, k);
    ctx.beginPath();
    ctx.ellipse(this.X(-281), this.Y(-1), 6 * k, 9 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  private drawLabels(ctx: CanvasRenderingContext2D, reached: number) {
    const k = this.L.k;
    const big = Math.max(11, 12.5 * k), small = Math.max(9, 8.6 * k);
    const ink = 'rgba(30,29,27,0.84)', soft = 'rgba(30,29,27,0.68)';
    // 章名（賈島〈尋隱者不遇〉）
    for (const [s, x, z, n] of [
      ['松下問童子', 106, 118, 1], ['言師採藥去', 106, -106, 2], ['只在此山中', 106, -238, 3], ['雲深不知處', 116, -428, 4], ['叩仙門', -4, -396, 5],
    ] as const) if (n <= reached) vtext(ctx, s, this.X(z), this.Y(x), big, ink);
    // 地名
    for (const [s, x, z] of [
      ['山村', -26, 152], ['古松', -6, -21], ['竹海', -26, -112], ['飛瀑', -18, -197], ['劍冢', -12, -263.5],
      ['雲根島', i1.x - i1.r - 2, i1.z], ['鶴棲島', i2.x - i2.r - 2, i2.z], ['雷池島', i3.x - i3.r - 2, i3.z],
      ['天階台', i4.x - i4.r - 2, i4.z], ['仙宗', SUMMIT.x + 6, SUMMIT.z],
    ] as const) if (chapterAt(x, z) <= reached) vtext(ctx, s, this.X(z), this.Y(x), small, soft);
  }

  /** 還沒走到的章節：蓋上一層雲 */
  private drawFog(ctx: CanvasRenderingContext2D, L: Layout, reached: number) {
    if (reached >= 5) return;
    const cell = 3, cols = Math.ceil(MW / cell), rows = Math.ceil(MH / cell);
    const m = document.createElement('canvas');
    m.width = cols;
    m.height = rows;
    const mctx = m.getContext('2d')!;
    const im = mctx.createImageData(cols, rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = X_T - (j + 0.5) * cell, z = Z_L + (i + 0.5) * cell;
        const nx = (valueNoise2(x * 0.05, z * 0.05, 41) - 0.5) * 24, nz = (valueNoise2(x * 0.05 + 7, z * 0.05, 43) - 0.5) * 24;
        im.data[(j * cols + i) * 4 + 3] = chapterAt(x + nx, z + nz) > reached ? 245 : 0;
      }
    }
    mctx.putImageData(im, 0, 0);
    const f = document.createElement('canvas');
    f.width = Math.ceil(L.pw * L.dpr);
    f.height = Math.ceil(L.ph * L.dpr);
    const fctx = f.getContext('2d')!;
    fctx.scale(L.dpr, L.dpr);
    fctx.fillStyle = 'rgb(243,237,223)';
    fctx.fillRect(0, 0, L.pw, L.ph);
    fctx.strokeStyle = 'rgba(30,29,27,0.2)';
    fctx.lineWidth = Math.max(0.8, L.k);
    fctx.lineCap = 'round';
    const rnd = mulberry32(12);
    const step = 34 * Math.max(0.6, L.k);
    for (let y = step * 0.4; y < L.ph; y += step * 0.62) {
      for (let x = (Math.floor(y / step) % 2) * step * 0.5; x < L.pw; x += step) {
        curl(fctx, x + (rnd() - 0.5) * step * 0.4, y + (rnd() - 0.5) * step * 0.25, step * (0.16 + rnd() * 0.08), rnd() < 0.5 ? 1 : -1);
      }
    }
    fctx.setTransform(1, 0, 0, 1, 0, 0);
    fctx.globalCompositeOperation = 'destination-in';
    fctx.imageSmoothingEnabled = true;
    fctx.filter = `blur(${Math.round(2 * L.dpr)}px)`;
    const pad = 4 * L.dpr; // 模糊會把邊緣變淡：遮罩畫得比畫心大一點
    fctx.drawImage(m, -pad, -pad, f.width + pad * 2, f.height + pad * 2);
    ctx.drawImage(f, L.px, L.py, L.pw, L.ph);
  }

  /** 來時路：朱色虛線 */
  private drawTrail(ctx: CanvasRenderingContext2D, s: MapState) {
    const k = this.L.k;
    ctx.save();
    ctx.strokeStyle = 'rgba(184,52,40,0.78)';
    ctx.lineWidth = Math.max(1, 1.25 * k);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([2.4 * k, 2.8 * k]);
    for (const seg of s.trail) {
      if (seg.length < 4) continue;
      ctx.beginPath();
      for (let i = 0; i < seg.length; i += 2) {
        const X = this.X(seg[i + 1]), Y = this.Y(seg[i]);
        if (i === 0) ctx.moveTo(X, Y);
        else ctx.lineTo(X, Y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  /** 石燈：點亮的是朱紅、帶一圈光暈；沒點的是空心墨圈 */
  private drawLanterns(ctx: CanvasRenderingContext2D, s: MapState) {
    const k = Math.max(0.8, this.L.k);
    for (const l of s.lanterns) {
      if (chapterAt(l.x, l.z) > s.reached) continue;
      const X = this.X(l.z), Y = this.Y(l.x);
      if (l.lit) {
        const g = ctx.createRadialGradient(X, Y, 0, X, Y, 7 * k);
        g.addColorStop(0, 'rgba(240,150,80,0.55)');
        g.addColorStop(1, 'rgba(240,150,80,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(X, Y, 7 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(30,29,27,0.85)';
      ctx.lineWidth = 1;
      // 小小的石燈：燈頂＋燈身
      ctx.beginPath();
      ctx.moveTo(X - 2.6 * k, Y - 1.6 * k);
      ctx.lineTo(X, Y - 3.6 * k);
      ctx.lineTo(X + 2.6 * k, Y - 1.6 * k);
      ctx.closePath();
      ctx.fillStyle = 'rgba(30,29,27,0.85)';
      ctx.fill();
      ctx.fillStyle = l.lit ? 'rgba(232,110,48,1)' : 'rgba(243,236,222,1)';
      ctx.fillRect(X - 1.7 * k, Y - 1.5 * k, 3.4 * k, 3.2 * k);
      ctx.strokeRect(X - 1.7 * k, Y - 1.5 * k, 3.4 * k, 3.2 * k);
      if (l.current) {
        ctx.strokeStyle = 'rgba(184,52,40,0.8)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(X, Y, 6 * k, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }
}

// ── 小圖示（古地圖的畫法：屋頂、牌坊、松、竹、劍） ──
function roof(ctx: CanvasRenderingContext2D, X: number, Y: number, s: number) {
  ctx.fillStyle = 'rgba(236,228,210,0.95)';
  ctx.strokeStyle = 'rgba(30,29,27,0.85)';
  ctx.lineWidth = Math.max(0.7, s * 0.12);
  ctx.fillRect(X - s * 0.55, Y, s * 1.1, s * 0.5);
  ctx.strokeRect(X - s * 0.55, Y, s * 1.1, s * 0.5);
  ctx.fillStyle = 'rgba(30,29,27,0.9)';
  ctx.beginPath();
  ctx.moveTo(X - s, Y + s * 0.06);
  ctx.quadraticCurveTo(X - s * 0.6, Y - s * 0.08, X - s * 0.48, Y - s * 0.6);
  ctx.lineTo(X + s * 0.48, Y - s * 0.6);
  ctx.quadraticCurveTo(X + s * 0.6, Y - s * 0.08, X + s, Y + s * 0.06);
  ctx.closePath();
  ctx.fill();
}

function gate(ctx: CanvasRenderingContext2D, X: number, Y: number, s: number) {
  ctx.strokeStyle = 'rgba(30,29,27,0.88)';
  ctx.lineWidth = Math.max(0.8, s * 0.16);
  ctx.beginPath();
  ctx.moveTo(X - s * 0.55, Y + s * 0.6);
  ctx.lineTo(X - s * 0.55, Y - s * 0.3);
  ctx.moveTo(X + s * 0.55, Y + s * 0.6);
  ctx.lineTo(X + s * 0.55, Y - s * 0.3);
  ctx.moveTo(X - s * 0.75, Y - s * 0.05);
  ctx.lineTo(X + s * 0.75, Y - s * 0.05);
  ctx.stroke();
  ctx.fillStyle = 'rgba(30,29,27,0.9)';
  ctx.beginPath();
  ctx.moveTo(X - s, Y - s * 0.32);
  ctx.quadraticCurveTo(X - s * 0.7, Y - s * 0.42, X - s * 0.6, Y - s * 0.62);
  ctx.lineTo(X + s * 0.6, Y - s * 0.62);
  ctx.quadraticCurveTo(X + s * 0.7, Y - s * 0.42, X + s, Y - s * 0.32);
  ctx.closePath();
  ctx.fill();
}

function pine(ctx: CanvasRenderingContext2D, X: number, Y: number, s: number) {
  ctx.strokeStyle = 'rgba(30,29,27,0.88)';
  ctx.lineWidth = Math.max(0.8, s * 0.14);
  ctx.beginPath();
  ctx.moveTo(X - s * 0.1, Y + s * 0.8);
  ctx.quadraticCurveTo(X + s * 0.25, Y + s * 0.2, X - s * 0.05, Y - s * 0.5);
  ctx.stroke();
  ctx.fillStyle = 'rgba(34,44,36,0.85)';
  for (const [ox, oy, w] of [[-0.35, -0.55, 0.62], [0.32, -0.15, 0.55], [-0.25, 0.18, 0.45]]) {
    ctx.beginPath();
    ctx.ellipse(X + ox * s, Y + oy * s, w * s, w * s * 0.32, -0.08, 0, Math.PI * 2);
    ctx.fill();
  }
}

function bamboo(ctx: CanvasRenderingContext2D, X: number, Y: number, s: number, rnd: () => number) {
  // 「个」：從葉柄往左下、下、右下撇出三片
  const a0 = (rnd() - 0.5) * 0.5;
  for (const da of [-0.62, 0, 0.62]) {
    const a = a0 + da;
    ctx.beginPath();
    ctx.moveTo(X, Y);
    ctx.lineTo(X + Math.sin(a) * s, Y + Math.cos(a) * s);
    ctx.stroke();
  }
}

function sword(ctx: CanvasRenderingContext2D, X: number, Y: number, s: number) {
  ctx.strokeStyle = 'rgba(30,29,27,0.9)';
  ctx.lineWidth = Math.max(0.9, s * 0.13);
  ctx.beginPath();
  ctx.moveTo(X + s * 0.18, Y - s * 0.8);
  ctx.lineTo(X - s * 0.12, Y + s * 0.7);
  ctx.moveTo(X - s * 0.32, Y - s * 0.35);
  ctx.lineTo(X + s * 0.45, Y - s * 0.22);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(63,182,200,0.8)';
  ctx.lineWidth = Math.max(0.6, s * 0.07);
  ctx.beginPath();
  ctx.arc(X, Y, s * 0.95, 0, Math.PI * 2);
  ctx.stroke();
}

/** 紙紋：細點與纖維 */
function makeGrain(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 160, 160);
  const rnd = mulberry32(3);
  for (let i = 0; i < 900; i++) {
    const v = 200 + Math.floor(rnd() * 55);
    ctx.fillStyle = `rgba(${v - 30},${v - 40},${v - 60},${0.25 + rnd() * 0.35})`;
    ctx.fillRect(rnd() * 160, rnd() * 160, 1, 1);
  }
  ctx.strokeStyle = 'rgba(150,130,100,0.18)';
  ctx.lineWidth = 0.6;
  for (let i = 0; i < 40; i++) {
    const x = rnd() * 160, y = rnd() * 160, a = rnd() * Math.PI, l = 4 + rnd() * 10;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  return c;
}
