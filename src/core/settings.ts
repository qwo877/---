/** 設定（畫質、描邊、音量、滑鼠靈敏度）：存在本機，和存檔分開（重新開始不會清掉） */
export interface Settings {
  /** 畫質：0 低（解析度低、少幾層雲）、1 中、2 高 */
  quality: 0 | 1 | 2;
  /** 描邊濃淡 0.3..1 */
  lines: number;
  music: number;
  sfx: number;
  amb: number;
  /** 滑鼠靈敏度倍率 0.4..2 */
  sens: number;
}

const KEY = 'kou-xian-men-settings';
const defaults = (): Settings => ({ quality: 2, lines: 1, music: 0.7, sfx: 0.8, amb: 0.7, sens: 1 });

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...defaults(), ...JSON.parse(raw) } : defaults();
  } catch {
    return defaults();
  }
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 無法存也照常遊玩 */ }
}
