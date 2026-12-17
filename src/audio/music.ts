import type { Sfx } from './sfx';

export type Mood = 'title' | 'village' | 'bamboo' | 'cliff' | 'sky' | 'summit' | 'silent';

/** 五聲音階（宮商角徵羽）：從 root 往上排 n 個音 */
function pentatonic(root: number, n: number): number[] {
  const steps = [0, 2, 4, 7, 9];
  const out: number[] = [];
  for (let i = 0; out.length < n; i++) out.push(root * Math.pow(2, (Math.floor(i / 5) * 12 + steps[i % 5]) / 12));
  return out;
}

interface MoodDef {
  /** 旋律用的音（由低到高） */
  scale: number[];
  /** 句首偶爾撥一下的低音 */
  bass: number[];
  /** 旋律繞著哪個音轉（scale 的索引）；句尾回到這附近 */
  center: number;
  /** 一拍幾秒 */
  beat: number;
  notes: [number, number];
  /** 句與句之間的留白（秒） */
  rest: [number, number];
  vel: number;
  /** 用簫吹長音（雲海） */
  flute?: boolean;
  /** 每隔幾秒遠處一聲鐘（仙宗） */
  bell?: number;
}

const MOODS: Record<Exclude<Mood, 'silent'>, MoodDef> = {
  // 標題：D 宮，慢、疏
  title: { scale: pentatonic(293.66, 11), bass: [73.42, 110], center: 4, beat: 0.66, notes: [4, 6], rest: [3, 6], vel: 0.3 },
  // 山村、古松：D 宮，明亮
  village: { scale: pentatonic(293.66, 11), bass: [73.42, 110, 146.83], center: 4, beat: 0.5, notes: [5, 8], rest: [5, 10], vel: 0.28 },
  // 竹海、飛瀑：G 宮，流動
  bamboo: { scale: pentatonic(196, 12), bass: [98, 146.83], center: 5, beat: 0.42, notes: [6, 10], rest: [5, 9], vel: 0.26 },
  // 崖壁、棧道、劍冢：D 宮的音繞著羽音（B）轉，偏陰，低而疏
  cliff: { scale: pentatonic(146.83, 11), bass: [61.74, 82.41, 123.47], center: 4, beat: 0.7, notes: [3, 6], rest: [6, 12], vel: 0.3 },
  // 雲海：簫吹長音，E 商
  sky: { scale: pentatonic(293.66, 10), bass: [82.41, 123.47], center: 6, beat: 0.9, notes: [3, 5], rest: [4, 8], vel: 0.24, flute: true },
  // 仙宗：D 宮慢板，遠處的鐘
  summit: { scale: pentatonic(293.66, 11), bass: [73.42, 110], center: 4, beat: 0.75, notes: [4, 7], rest: [5, 9], vel: 0.26, bell: 22 },
};

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
function pick<T>(items: [T, number][]): T {
  let r = Math.random() * items.reduce((s, [, w]) => s + w, 0);
  for (const [v, w] of items) { r -= w; if (r <= 0) return v; }
  return items[0][0];
}

/**
 * 配樂：依所在的地方換調子，用五聲音階隨機走出一句一句的旋律（古箏或簫），句與句之間留白。
 * 換地方時不會硬切，等這句彈完、下一句就換成新的調子。
 */
export class Music {
  private mood: Mood = 'silent';
  private wait = 1.5;
  private bellT = 6;

  constructor(private sfx: Sfx) {}

  update(dt: number, mood: Mood) {
    if (!this.sfx.ready) return;
    if (mood !== this.mood) {
      this.mood = mood;
      if (this.wait > 3) this.wait = rnd(1.5, 3);
    }
    if (mood === 'silent') return;
    const def = MOODS[mood];
    this.wait -= dt;
    if (this.wait <= 0) this.wait = this.phrase(def) + rnd(def.rest[0], def.rest[1]);
    if (def.bell) {
      this.bellT -= dt;
      if (this.bellT <= 0) { this.sfx.bellFar(0, 0.35); this.bellT = def.bell * rnd(0.8, 1.3); }
    }
  }

  /** 彈一句；回傳這句多長（秒） */
  private phrase(def: MoodDef): number {
    const s = this.sfx;
    const top = def.scale.length - 1;
    let idx = Math.max(0, Math.min(top, def.center + Math.round(rnd(-2, 2))));
    const n = Math.round(rnd(def.notes[0], def.notes[1]));
    let t = 0;
    if (Math.random() < 0.7) s.note(def.bass[Math.floor(Math.random() * def.bass.length)], 0, { vel: def.vel * 0.9, dur: 4.5 });
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      // 句尾往中心音收
      if (last) idx = Math.max(0, Math.min(top, def.center + (Math.random() < 0.5 ? 0 : Math.sign(idx - def.center))));
      const len = last ? rnd(2, 3) : pick<number>([[1, 0.5], [0.5, 0.22], [2, 0.16], [1.5, 0.12]]);
      const f = def.scale[idx];
      if (def.flute) {
        s.xiao(f, t, len * def.beat * 1.3 + 0.4, def.vel * 0.6);
        if (Math.random() < 0.3) s.note(f / 2, t, { vel: def.vel * 0.5, dur: 3 });
      } else {
        const bend = last && Math.random() < 0.35 ? (Math.random() < 0.5 ? 2 : -2) : 0;
        s.note(f, t, { vel: def.vel * rnd(0.8, 1.1), dur: len * def.beat + 1.3, bend, vib: len >= 2 ? 0.005 : 0 });
        if (Math.random() < 0.14) s.note(f / 2, t, { vel: def.vel * 0.55, dur: 2.2 });
      }
      t += len * def.beat;
      // 隨機走：大多一兩步，偶爾跳；離中心太遠就拉回來
      let step = pick<number>([[1, 0.34], [-1, 0.34], [2, 0.11], [-2, 0.11], [3, 0.05], [-3, 0.05]]);
      if (Math.abs(idx + step - def.center) > 4) step = -Math.sign(step) * Math.abs(step);
      idx = Math.max(0, Math.min(top, idx + step));
    }
    return t;
  }
}
