const THREE_CLAMP = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** 程序合成音效（Web Audio）：不需要任何音檔 */
export class Sfx {
  private ctx: AudioContext | null = null;
  /** 音效線路（音量＝音效音量） */
  private master!: GainNode;
  /** 最後的總輸出 */
  private out!: GainNode;
  /** 配樂、環境音的線路 */
  private musicOut!: GainNode;
  private musicVerbIn!: GainNode;
  private musicZheng!: GainNode;
  private ambOut!: GainNode;
  private noiseBuf!: AudioBuffer;
  /** 音量（0..1）：音樂、音效、環境音 */
  private vol = { music: 0.7, sfx: 0.8, amb: 0.7 };

  get ready() { return !!this.ctx; }
  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  setVolumes(v: { music: number; sfx: number; amb: number }) {
    this.vol = { ...v };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.sfx * 0.75, t, 0.05);
    this.musicOut.gain.setTargetAtTime(v.music * 0.55, t, 0.05);
    this.ambOut.gain.setTargetAtTime(v.amb * 0.9, t, 0.05);
  }

  /** 需在使用者互動後呼叫（瀏覽器限制） */
  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.out = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor();
    this.out.connect(comp).connect(this.ctx.destination);
    this.master = this.ctx.createGain();
    this.master.gain.value = this.vol.sfx * 0.75;
    this.master.connect(this.out);
    this.musicOut = this.ctx.createGain();
    this.musicOut.gain.value = this.vol.music * 0.55;
    this.musicOut.connect(this.out);
    this.ambOut = this.ctx.createGain();
    this.ambOut.gain.value = this.vol.amb * 0.9;
    this.ambOut.connect(this.out);
    // 山谷殘響：程式產生的 7 秒衰減脈衝響應
    this.reverb = this.ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(7, 2.6);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.9;
    this.reverbIn = this.ctx.createGain();
    this.reverbIn.connect(this.reverb).connect(wet).connect(this.master);
    // 遠山回音：低通回授延遲
    this.echoIn = this.ctx.createGain();
    const delay = this.ctx.createDelay(2);
    delay.delayTime.value = 0.62;
    const fb = this.ctx.createGain();
    fb.gain.value = 0.38;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    this.echoIn.connect(delay).connect(lp).connect(fb).connect(delay);
    lp.connect(this.reverbIn);
    lp.connect(this.master);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // 古箏的琴身：低頻共鳴＋高頻的金屬弦光澤，再送進殘響
    const body = this.ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 260;
    body.Q.value = 0.9;
    body.gain.value = 4;
    const shine = this.ctx.createBiquadFilter();
    shine.type = 'highshelf';
    shine.frequency.value = 2800;
    shine.gain.value = 3;
    this.zhengBus = this.ctx.createGain();
    this.zhengBus.gain.value = 0.9;
    this.zhengBus.connect(body).connect(shine);
    shine.connect(this.master);
    const send = this.ctx.createGain();
    send.gain.value = 0.35;
    shine.connect(send).connect(this.reverbIn);
    // 配樂：自己的殘響（音效音量調小時，音樂的殘響不跟著不見）
    const mverb = this.ctx.createConvolver();
    mverb.buffer = this.makeImpulse(5, 2.4);
    const mwet = this.ctx.createGain();
    mwet.gain.value = 0.8;
    this.musicVerbIn = this.ctx.createGain();
    this.musicVerbIn.connect(mverb).connect(mwet).connect(this.musicOut);
    const body2 = this.ctx.createBiquadFilter();
    body2.type = 'peaking';
    body2.frequency.value = 260;
    body2.Q.value = 0.9;
    body2.gain.value = 4;
    this.musicZheng = this.ctx.createGain();
    this.musicZheng.connect(body2);
    body2.connect(this.musicOut);
    const msend = this.ctx.createGain();
    msend.gain.value = 0.45;
    body2.connect(msend).connect(this.musicVerbIn);
    this.startAmbience();
    // 背景裡把二十一根弦先算好（結局那一刻才不會卡一下）
    let k = 0;
    const warm = () => {
      if (k >= Sfx.STR.length) return;
      this.zhengString(Sfx.STR[k++]);
      window.setTimeout(warm, 40);
    };
    window.setTimeout(warm, 1500);
  }

  private zhengBus!: GainNode;
  /** 排程中的古箏音符送到音樂線路（通關曲、結局曲） */
  private toMusic = false;
  /** 給配樂用：撥一根弦（走音樂線路） */
  note(freq: number, when: number, o: { vel?: number; bend?: number; vib?: number; dur?: number } = {}) {
    this.zheng(freq, when, { ...o, music: true });
  }
  private zhengCache = new Map<number, { buf: AudioBuffer; f: number }>();

  /**
   * 古箏的一根弦：Karplus-Strong 撥弦（預先算好波形、依音高快取）。
   * 週期取整數樣本，實際音高差一點點，播放時用 playbackRate 補正。
   */
  private zhengString(freq: number) {
    const key = Math.round(freq * 10);
    const hit = this.zhengCache.get(key);
    if (hit) return hit;
    const c = this.ctx!, sr = c.sampleRate;
    const N = Math.max(2, Math.round(sr / freq));
    const len = Math.floor(sr * 3.6);
    const buf = c.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const ring = new Float32Array(N);
    // 撥弦：一段雜訊，撥點靠近琴碼（梳狀濾波）讓聲音帶金屬的亮
    for (let i = 0; i < N; i++) ring[i] = Math.random() * 2 - 1;
    const pick = Math.max(1, Math.round(N / 7));
    for (let i = N - 1; i >= pick; i--) ring[i] -= ring[i - pick] * 0.7;
    // 衰減：低音餘韻長；高音的平均濾波權重放輕（不然一撥就沒了）
    const loss = 1 - 0.0007 * Math.pow(freq / 220, 0.6);
    const S = 0.42 - 0.3 * THREE_CLAMP(Math.log2(freq / 146.83) / 3, 0, 1);
    let idx = 0;
    for (let i = 0; i < len; i++) {
      const a = ring[idx], b = ring[idx + 1 === N ? 0 : idx + 1];
      ring[idx] = loss * ((1 - S) * a + S * b);
      out[i] = a;
      idx = idx + 1 === N ? 0 : idx + 1;
    }
    // 起音的撥片聲
    for (let i = 0; i < Math.min(len, 160); i++) out[i] += (Math.random() * 2 - 1) * 0.35 * (1 - i / 160);
    const res = { buf, f: sr / (N + S) };
    this.zhengCache.set(key, res);
    return res;
  }

  /**
   * 撥一根古箏弦。bend：撥完之後按弦把音推高幾個半音（滑音）；vib：揉弦的深度；dur：多久後收掉。
   */
  zheng(freq: number, when = 0, o: { vel?: number; bend?: number; bendAt?: number; vib?: number; dur?: number; music?: boolean } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const { buf, f } = this.zhengString(freq);
    const src = c.createBufferSource();
    src.buffer = buf;
    const rate = freq / f;
    src.playbackRate.setValueAtTime(rate, t);
    if (o.bend) {
      const at = t + (o.bendAt ?? 0.25);
      src.playbackRate.setValueAtTime(rate, at);
      src.playbackRate.linearRampToValueAtTime(rate * Math.pow(2, o.bend / 12), at + 0.22);
    }
    const dur = o.dur ?? 3.2;
    if (o.vib) {
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.frequency.value = 5.2;
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(rate * o.vib, t + 0.5);
      lfo.connect(depth).connect(src.playbackRate);
      lfo.start(t);
      lfo.stop(t + dur + 0.1);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(o.vel ?? 0.5, t);
    g.gain.setTargetAtTime(0.0001, t + Math.max(0.05, dur - 0.25), 0.08);
    src.connect(g).connect((o.music ?? this.toMusic) ? this.musicZheng : this.zhengBus);
    src.start(t);
    src.stop(t + dur + 0.1);
  }

  /**
   * 簫：氣聲＋略帶三角波的正弦，慢起慢收、帶一點揉音（配樂用）。
   */
  xiao(freq: number, when: number, dur: number, vel = 0.2) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
    o.type = 'sine';
    o2.type = 'triangle';
    o.frequency.value = freq;
    o2.frequency.value = freq;
    const lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = 4.6;
    depth.gain.setValueAtTime(0, t);
    depth.gain.linearRampToValueAtTime(freq * 0.006, t + Math.min(1.2, dur * 0.5));
    lfo.connect(depth);
    depth.connect(o.frequency);
    depth.connect(o2.frequency);
    const mix2 = c.createGain();
    mix2.gain.value = 0.25;
    lp.type = 'lowpass';
    lp.frequency.value = freq * 4;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vel, t + Math.min(0.35, dur * 0.3));
    g.gain.setValueAtTime(vel * 0.85, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    o2.connect(mix2).connect(g);
    // 氣聲
    const n = c.createBufferSource(), nb = c.createBiquadFilter(), ng = c.createGain();
    n.buffer = this.noiseBuf;
    n.loop = true;
    nb.type = 'bandpass';
    nb.frequency.value = freq * 2;
    nb.Q.value = 2.5;
    ng.gain.value = vel * 0.18;
    n.connect(nb).connect(ng).connect(g);
    g.connect(lp).connect(this.musicOut);
    const send = c.createGain();
    send.gain.value = 0.6;
    lp.connect(send).connect(this.musicVerbIn);
    for (const x of [o, o2, lfo]) { x.start(t); x.stop(t + dur + 0.05); }
    n.start(t, Math.random() * 0.5);
    n.stop(t + dur + 0.05);
  }

  /** 遠處的寺鐘（配樂用：送進音樂線路） */
  bellFar(when = 0, power = 0.35) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + when;
    const f = 98;
    for (const [ratio, amp, dec] of [[0.5, 0.3, 9], [1, 0.22, 7], [1.19, 0.1, 5], [2, 0.08, 3.5], [2.52, 0.04, 2.2]] as const) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.value = f * ratio;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp * power, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      o.connect(g);
      g.connect(this.musicOut);
      g.connect(this.musicVerbIn);
      o.start(t);
      o.stop(t + dec + 0.1);
    }
  }

  // ── 環境音：風、水、雲海的氣流；鳥叫由外面按時機呼叫 ──
  private amb: Record<'wind' | 'water' | 'sky', { g: GainNode; f: BiquadFilterNode }> | null = null;
  private startAmbience() {
    const c = this.ctx!;
    const loop = (type: BiquadFilterType, freq: number, q: number) => {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noiseBuf;
      s.loop = true;
      s.playbackRate.value = 0.97 + Math.random() * 0.06;
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      g.gain.value = 0;
      s.connect(f).connect(g).connect(this.ambOut);
      s.start(0, Math.random());
      return { g, f };
    };
    this.amb = { wind: loop('bandpass', 380, 0.7), water: loop('lowpass', 900, 0.4), sky: loop('highpass', 2600, 0.3) };
  }

  /** 環境音的強度（0..1），每格由外面依位置算好傳進來；gust 0..1 讓風聲一陣一陣起伏 */
  ambience(o: { wind: number; water: number; sky: number; gust: number }) {
    if (!this.ctx || !this.amb) return;
    const t = this.ctx.currentTime;
    this.amb.wind.g.gain.setTargetAtTime(o.wind * (0.05 + 0.1 * o.gust), t, 0.4);
    this.amb.wind.f.frequency.setTargetAtTime(260 + o.gust * 420, t, 0.6);
    this.amb.water.g.gain.setTargetAtTime(o.water * 0.22, t, 0.3);
    this.amb.sky.g.gain.setTargetAtTime(o.sky * 0.035, t, 0.6);
  }

  /** 鳥鳴：兩三聲往上滑的短哨（pan：-1 左 ～ 1 右） */
  bird(pan = 0, high = 1) {
    if (!this.ctx) return;
    const c = this.ctx;
    const p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.ambOut);
    const base = (2200 + Math.random() * 1600) * high;
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const t = c.currentTime + i * (0.11 + Math.random() * 0.05);
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(base * (0.85 + Math.random() * 0.1), t);
      o.frequency.exponentialRampToValueAtTime(base * (1.15 + Math.random() * 0.2), t + 0.07);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.05, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(p);
      o.start(t);
      o.stop(t + 0.12);
    }
  }

  /** 古箏琴弦（D 宮五聲：D E 升F A B，二十一弦） */
  private static readonly STR = [73.42, 82.41, 92.5, 110, 123.47, 146.83, 164.81, 185, 220, 246.94,
    293.66, 329.63, 369.99, 440, 493.88, 587.33, 659.25, 739.99, 880, 987.77, 1174.66];

  /** 刮奏：從第 a 弦刮到第 b 弦 */
  private gliss(a: number, b: number, when: number, dur: number, vel = 0.22) {
    const n = Math.abs(b - a);
    for (let i = 0; i <= n; i++) {
      const k = a + Math.sign(b - a) * i;
      this.zheng(Sfx.STR[k], when + (i / Math.max(1, n)) * dur, { vel: vel * (0.7 + 0.3 * Math.sin((i / Math.max(1, n)) * Math.PI)), dur: 2.2 });
    }
  }

  /** 搖指：同一根弦快速反覆撥 */
  private tremolo(k: number, when: number, dur: number, vel = 0.22) {
    for (let t = 0; t < dur; t += 0.065) this.zheng(Sfx.STR[k], when + t, { vel: vel * (0.8 + Math.random() * 0.3), dur: 0.5 });
  }

  /** 照譜彈：[拍, 弦, 力度, 拍長, 滑音半音?] */
  private score(notes: [number, number, number, number, number?][], beat: number, start = 0) {
    for (const [b, k, v, len, bend] of notes) {
      this.zheng(Sfx.STR[k], start + b * beat, { vel: v, dur: Math.max(0.6, len * beat + 0.8), bend, bendAt: 0.2, vib: len >= 2 ? 0.006 : 0 });
    }
  }

  private reverb!: ConvolverNode;
  private reverbIn!: GainNode;
  private echoIn!: GainNode;

  private makeImpulse(seconds: number, decay: number): AudioBuffer {
    const c = this.ctx!;
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // 低通過的雜訊：殘響尾巴偏暗，像山谷而非浴室
        lp += (Math.random() * 2 - 1 - lp) * 0.18;
        d[i] = lp * Math.pow(1 - t, decay) * (i < c.sampleRate * 0.03 ? i / (c.sampleRate * 0.03) : 1);
      }
    }
    return buf;
  }

  /** 深山古寺鐘：撞木悶響＋長嗡音＋不和諧泛音的緩慢拍頻，送進殘響與回音 */
  private templeBell(power: number) {
    const c = this.ctx!, t = c.currentTime;
    const bus = c.createGain();
    bus.gain.value = 0.55 + power * 0.35;
    bus.connect(this.master);
    bus.connect(this.reverbIn);
    bus.connect(this.echoIn);
    const f = 110; // 基音（大鐘偏低）
    const partials: [number, number, number, number][] = [
      // 倍率, 音量, 衰減秒數, 拍頻(Hz)
      [0.5, 0.42, 14, 0.35],   // hum 嗡音
      [1.0, 0.3, 11, 0.6],     // prime
      [1.19, 0.16, 7, 0.9],    // 小三度（鐘的特徵）
      [1.5, 0.12, 6, 0.5],
      [2.0, 0.14, 5, 1.1],     // nominal
      [2.52, 0.07, 3.2, 0],
      [3.01, 0.05, 2.2, 0],
      [4.17, 0.035, 1.4, 0],
    ];
    for (const [ratio, amp, dec, beat] of partials) {
      for (const det of beat ? [-beat / 2, beat / 2] : [0]) {
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'sine';
        o.frequency.value = f * ratio + det;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(amp / (beat ? 2 : 1), t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
        o.connect(g).connect(bus);
        o.start(t);
        o.stop(t + dec + 0.1);
      }
    }
    // 撞木：低頻悶響
    const s = c.createBufferSource(), g = c.createGain(), bq = c.createBiquadFilter();
    s.buffer = this.noiseBuf;
    bq.type = 'lowpass';
    bq.frequency.value = 260;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    s.connect(bq).connect(g).connect(bus);
    s.start(t);
    s.stop(t + 0.3);
  }

  /** 谷風：先是遠處漸起的呼聲（預兆），接著一陣強風掃過，再慢慢歇下 */
  private gust(power: number) {
    const c = this.ctx!, t = c.currentTime;
    const dur = 3.3;
    const layers: [number, number, number, number][] = [
      // 起始頻率, 最強時頻率, Q, 音量
      [240, 620, 0.8, 0.42],
      [700, 1500, 2.5, 0.1],   // 呼嘯
      [90, 160, 0.7, 0.3],     // 低沉的風壓
    ];
    for (const [f0, f1, q, amp] of layers) {
      const s = c.createBufferSource(), bq = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noiseBuf;
      s.loop = true;
      bq.type = 'bandpass';
      bq.Q.value = q;
      bq.frequency.setValueAtTime(f0, t);
      bq.frequency.linearRampToValueAtTime(f1, t + 1.3);
      bq.frequency.linearRampToValueAtTime(f0 * 1.15, t + dur);
      const peak = amp * Math.max(0.05, power);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak * 0.22, t + 0.85);  // 預兆：風聲漸起
      g.gain.exponentialRampToValueAtTime(peak, t + 1.25);         // 陣風打到
      g.gain.setValueAtTime(peak, t + 2.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(bq).connect(g);
      g.connect(this.master);
      g.connect(this.reverbIn);
      s.start(t, Math.random() * 0.8);
      s.stop(t + dur + 0.1);
    }
  }

  /** 天雷：一聲炸裂＋長長的悶雷滾過山谷 */
  private thunder(power: number) {
    const c = this.ctx!, t = c.currentTime;
    const bus = c.createGain();
    bus.gain.value = 0.35 + power * 0.65;
    bus.connect(this.master);
    bus.connect(this.reverbIn);
    const layer = (f0: number, f1: number, peak: number, attack: number, decay: number, q = 0.7, delay = 0) => {
      const s = c.createBufferSource(), bq = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noiseBuf;
      s.loop = true;
      bq.type = 'lowpass';
      bq.Q.value = q;
      bq.frequency.setValueAtTime(f0, t + delay);
      bq.frequency.exponentialRampToValueAtTime(f1, t + delay + attack + decay);
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(peak, t + delay + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + attack + decay);
      s.connect(bq).connect(g).connect(bus);
      s.start(t + delay, Math.random() * 0.5);
      s.stop(t + delay + attack + decay + 0.1);
    };
    layer(5000, 300, 0.8, 0.003, 0.5, 0.9);
    layer(900, 60, 0.6, 0.02, 2.6, 0.6, 0.05);
    layer(300, 40, 0.45, 0.4, 2.2, 0.5, 0.35);
  }

  /** 堂鼓：鼓皮一震的低沉「咚」（快速下滑的低頻）＋鼓框的木頭聲，送進殘響與回音 */
  private drum(power: number) {
    const c = this.ctx!, t = c.currentTime;
    const bus = c.createGain();
    bus.gain.value = 0.5 + power * 0.5;
    bus.connect(this.master);
    bus.connect(this.reverbIn);
    bus.connect(this.echoIn);
    const thump = (f0: number, f1: number, peak: number, decay: number, delay = 0) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t + delay);
      o.frequency.exponentialRampToValueAtTime(f1, t + delay + 0.22);
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(peak, t + delay + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + decay);
      o.connect(g).connect(bus);
      o.start(t + delay);
      o.stop(t + delay + decay + 0.05);
    };
    thump(150, 58, 0.9, 1.1);
    thump(240, 110, 0.25, 0.45);
    // 鼓皮的雜音與鼓框
    const s = c.createBufferSource(), bq = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noiseBuf;
    bq.type = 'lowpass';
    bq.frequency.setValueAtTime(1600, t);
    bq.frequency.exponentialRampToValueAtTime(180, t + 0.15);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    s.connect(bq).connect(g).connect(bus);
    s.start(t, Math.random() * 0.5);
    s.stop(t + 0.22);
  }

  /** 御劍時的風聲（持續）：level 0..1 */
  private flyNode: { g: GainNode; bq: BiquadFilterNode } | null = null;
  setFlight(level: number) {
    if (!this.ctx) return;
    if (!this.flyNode) {
      const c = this.ctx;
      const s = c.createBufferSource(), bq = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noiseBuf;
      s.loop = true;
      bq.type = 'bandpass';
      bq.Q.value = 0.6;
      bq.frequency.value = 400;
      g.gain.value = 0;
      s.connect(bq).connect(g).connect(this.master);
      s.start();
      this.flyNode = { g, bq };
    }
    const t = this.ctx.currentTime;
    this.flyNode.g.gain.setTargetAtTime(level * 0.22, t, 0.15);
    this.flyNode.bq.frequency.setTargetAtTime(300 + level * 900, t, 0.2);
  }

  /**
   * 結局曲〈叩仙門〉：古箏獨奏，D 宮。
   * 刮奏起 → 慢板主題（按音滑上去）→ 搖指 → 再現主題 → 低音收、往下的刮奏、泛音般的高音結束。
   */
  private endingTheme() {
    const B = 0.78; // 一拍
    this.gliss(5, 20, 0, 1.0, 0.2);
    this.zheng(Sfx.STR[0], 1.05, { vel: 0.55, dur: 4 });
    const s = 1.6;
    // 主題 A：A B D(→E) B A 升F E D
    this.score([
      [0, 13, 0.5, 1], [1, 14, 0.5, 1], [2, 15, 0.55, 2, 2], [4, 14, 0.45, 1], [5, 13, 0.45, 1],
      [6, 12, 0.45, 1], [7, 11, 0.45, 1], [8, 10, 0.55, 3],
      // 低音：D A D
      [0, 5, 0.35, 4], [4, 3, 0.3, 4], [8, 0, 0.4, 4],
    ], B, s);
    // 主題 B：升F A B D E（長、揉弦）D B A（滑下來）
    const s2 = s + 12 * B;
    this.score([
      [0, 12, 0.45, 1], [1, 13, 0.45, 1], [2, 14, 0.5, 1], [3, 15, 0.5, 1], [4, 16, 0.6, 3],
      [7, 15, 0.45, 1], [8, 14, 0.45, 1], [9, 13, 0.5, 2, -2],
      [0, 7, 0.3, 4], [4, 8, 0.32, 4], [8, 5, 0.35, 4],
    ], B, s2);
    // 搖指：A 長音，底下撥低音
    const s3 = s2 + 12 * B;
    this.tremolo(13, s3, 2.4 * B, 0.2);
    this.zheng(Sfx.STR[3], s3, { vel: 0.35, dur: 3 });
    // 再現：D B A 升F E D，低音收
    const s4 = s3 + 3 * B;
    this.score([
      [0, 15, 0.5, 1], [1, 14, 0.45, 1], [2, 13, 0.45, 1], [3, 12, 0.45, 1], [4, 11, 0.45, 1], [5, 10, 0.55, 4],
      [0, 5, 0.3, 3], [3, 3, 0.3, 2], [5, 0, 0.5, 5],
    ], B * 1.08, s4);
    // 往下的刮奏，最後一個高音（像泛音）
    const s5 = s4 + 9 * B * 1.08;
    this.gliss(20, 10, s5, 1.1, 0.14);
    this.zheng(Sfx.STR[15], s5 + 1.6, { vel: 0.28, dur: 4, vib: 0.004 });
    this.zheng(Sfx.STR[5], s5 + 1.6, { vel: 0.3, dur: 4 });
  }

  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private tone(freq: number, type: OscillatorType, peak: number, attack: number, decay: number, when = 0, detune = 0) {
    const c = this.ctx!, t = c.currentTime + when;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    this.env(g, t, peak, attack, decay);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + attack + decay + 0.05);
    return o;
  }

  private noise(peak: number, attack: number, decay: number, filter: BiquadFilterType, f0: number, f1: number, q = 1) {
    const c = this.ctx!, t = c.currentTime;
    const s = c.createBufferSource(), g = c.createGain(), bq = c.createBiquadFilter();
    s.buffer = this.noiseBuf;
    bq.type = filter;
    bq.Q.value = q;
    bq.frequency.setValueAtTime(f0, t);
    bq.frequency.exponentialRampToValueAtTime(f1, t + attack + decay);
    this.env(g, t, peak, attack, decay);
    s.connect(bq).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + attack + decay + 0.05);
  }

  /** 撥弦（各種提示音共用）：古箏音色 */
  private pluck(freq: number, peak = 0.25, decay = 1.6, when = 0) {
    this.zheng(freq, when, { vel: peak * 2.2, dur: decay + 0.4 });
  }

  play(name: string, power = 0.5) {
    if (!this.ctx) return;
    switch (name) {
      case 'swing': this.noise(0.18 + power * 0.2, 0.02, 0.16 + power * 0.1, 'bandpass', 900, 2600, 1.2); break;
      case 'wood': this.tone(180, 'triangle', 0.4, 0.002, 0.12); this.noise(0.25, 0.002, 0.08, 'bandpass', 1400, 600, 2); break;
      case 'clang': this.tone(820, 'square', 0.08, 0.002, 0.18); this.tone(1240, 'triangle', 0.1, 0.002, 0.25); break;
      case 'crack':
        this.noise(0.6, 0.004, 0.6, 'lowpass', 2400, 200, 0.7);
        this.tone(70, 'sine', 0.5, 0.005, 0.5);
        break;
      case 'bell': this.templeBell(power); break;
      case 'chime':
        this.pluck(1046, 0.12 + power * 0.1, 1.2);
        this.tone(1568, 'sine', 0.06 * (0.5 + power), 0.004, 0.9);
        break;
      case 'creak': this.noise(0.12, 0.05, 0.4, 'bandpass', 500, 300, 6); break;
      case 'whoosh': this.noise(0.25, 0.02, 0.25, 'bandpass', 600, 2400, 0.8); break;
      case 'gust': this.gust(power); break;
      case 'puff': this.noise(0.12, 0.01, 0.2, 'lowpass', 1600, 300, 0.7); break;
      case 'breakthrough': {
        this.tone(55, 'sine', 0.5, 0.01, 3.5);
        this.tone(110, 'triangle', 0.18, 0.01, 2.5);
        this.noise(0.4, 0.4, 1.2, 'bandpass', 300, 3000, 0.7);
        [392, 523, 659, 784].forEach((f, i) => this.pluck(f, 0.14, 2.4, 0.3 + i * 0.12));
        break;
      }
      case 'splinter':
        this.noise(0.55, 0.003, 0.35, 'bandpass', 2200, 500, 0.9);
        this.tone(130, 'triangle', 0.35, 0.003, 0.25);
        this.noise(0.25, 0.01, 0.5, 'lowpass', 900, 150, 0.7);
        break;
      case 'rumble': this.noise(0.35, 0.3, 1.6, 'lowpass', 220, 90, 0.8); break;
      case 'light': this.pluck(392, 0.2, 1.4); this.pluck(587, 0.14, 1.6, 0.09); break;
      case 'jump': this.noise(0.06, 0.01, 0.1, 'highpass', 1800, 3000); break;
      case 'land': this.noise(0.12 + power * 0.25, 0.004, 0.14, 'lowpass', 600, 120); break;
      case 'grab': this.noise(0.1, 0.004, 0.08, 'bandpass', 700, 400, 1.5); break;
      case 'charge': this.tone(330, 'sine', 0.08, 0.05, 0.3); this.tone(495, 'sine', 0.06, 0.05, 0.35); break;
      case 'respawn': this.pluck(294, 0.18, 1.8); this.pluck(220, 0.16, 2.2, 0.15); break;
      case 'talk': this.pluck(523, 0.07, 0.5); break;
      case 'clear': {
        // 章節完成：一道往上的刮奏，接一句「A B D（推到 E）」
        this.toMusic = true;
        this.gliss(8, 17, 0, 0.55, 0.18);
        this.score([[0, 13, 0.5, 1], [1, 14, 0.5, 1], [2, 15, 0.55, 3, 2], [2, 5, 0.35, 3]], 0.42, 0.75);
        this.toMusic = false;
        break;
      }
      case 'achieve':
        this.score([[0, 13, 0.4, 0.5], [0.5, 15, 0.45, 0.5], [1, 18, 0.5, 2]], 0.16);
        break;
      // 打開詩箋：一句往下走的古箏（D A E 推到 F#），底下一聲低音
      case 'poem':
        this.score([[0, 15, 0.24, 1], [1, 13, 0.22, 1], [2, 11, 0.26, 3, 2], [2, 5, 0.16, 3]], 0.38);
        break;
      // 遠處一聲寺鐘（〈一夢〉：忽聞天外一聲鐘）
      case 'bellFar': this.bellFar(0, 0.6); break;
      case 'qi':
        this.noise(0.3, 0.005, 0.22, 'bandpass', 1400, 5200, 1.4);
        this.tone(1320, 'sine', 0.1, 0.004, 0.35);
        this.tone(1980, 'sine', 0.05, 0.004, 0.45);
        break;
      case 'summon':
        this.tone(1568, 'triangle', 0.09, 0.003, 0.5);
        this.tone(2349, 'sine', 0.05, 0.003, 0.7);
        this.noise(0.12, 0.004, 0.18, 'highpass', 3000, 6000, 0.8);
        break;
      case 'talisman':
        [523, 659, 784, 1046].forEach((f, i) => this.pluck(f, 0.13, 1.6, i * 0.06));
        this.tone(440, 'sine', 0.1, 0.3, 0.9);
        break;
      case 'ring':
        this.pluck(1175, 0.12, 0.9);
        this.tone(1760, 'sine', 0.06, 0.004, 0.6);
        break;
      case 'thunder': this.thunder(power); break;
      case 'drum': this.drum(power); break;
      case 'rumbleFar': this.noise(0.12 + power * 0.18, 0.3, 0.9, 'lowpass', 180, 70, 0.7); break;
      case 'knock':
        this.tone(95, 'sine', 0.55, 0.003, 0.35);
        this.noise(0.4, 0.002, 0.12, 'lowpass', 900, 200, 1.2);
        break;
      case 'gate':
        this.noise(0.25, 0.6, 2.8, 'bandpass', 160, 90, 4);
        this.tone(55, 'sine', 0.3, 0.4, 2.8);
        [196, 262, 330, 392].forEach((f, i) => this.pluck(f, 0.12, 3, 1.2 + i * 0.25));
        break;
      case 'ending': this.toMusic = true; this.endingTheme(); this.toMusic = false; break;
    }
  }
}
