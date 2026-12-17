/** 本機存檔（localStorage 可能被封鎖，所有讀寫都包 try/catch） */
export interface SaveData {
  gender: 'male' | 'female';
  checkpoint: string | null;
  timeIndex: number;
  cleared: boolean;
  chaptersCleared: number[];
  abilities: { doubleJump: boolean; wallRun: boolean; airAttack: boolean; airDash: boolean; swordQi: boolean; swordStep: boolean; swordFly: boolean };
  spiritSword: boolean;
  /** 已達成的成就 id */
  achievements: string[];
  /** 成就用的累計：掉過的懸崖、被雷劈幾次、打木人樁幾下、說過話的弟子、讀過的詩（彩蛋） */
  stats: { cliffs: string[]; thunder: number; dummy: number; talked: string[]; poems: string[] };
  /** 畫卷上的來時路：一段一段的 [x0, z0, x1, z1, …]（傳送、重生就斷開另起一段） */
  trail: number[][];
}

const KEY = 'kou-xian-men-save-v1';
const defaults = (): SaveData => ({
  gender: 'male', checkpoint: null, timeIndex: 0, cleared: false, chaptersCleared: [],
  abilities: { doubleJump: false, wallRun: false, airAttack: false, airDash: false, swordQi: false, swordStep: false, swordFly: false },
  spiritSword: false,
  achievements: [], stats: { cliffs: [], thunder: 0, dummy: 0, talked: [], poems: [] },
  trail: [],
});

export function loadSave(): SaveData {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    const d = defaults();
    const p = JSON.parse(raw);
    return { ...d, ...p, abilities: { ...d.abilities, ...(p.abilities ?? {}) }, stats: { ...d.stats, ...(p.stats ?? {}) } };
  } catch {
    return defaults();
  }
}

export function writeSave(data: SaveData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* 無法存檔時照常遊玩 */
  }
}

export function clearSave() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
