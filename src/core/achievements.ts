/** 成就：名稱、說明；有累計的成就附上目標數；hidden = 隱藏成就（達成前清單上只顯示「？？？」） */
export interface AchievementDef { id: string; name: string; desc: string; goal?: number; stat?: string; hidden?: boolean; }

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'gate', name: '叩仙門', desc: '叩開仙門' },
  { id: 'zhuji', name: '咿！道爺我成了！', desc: '達成築基' },
  { id: 'cliffs', name: '懸崖下沒有奇遇', desc: '掉進過每一處懸崖底下', goal: 10, stat: 'cliffs' },
  { id: 'fooled', name: '師傅，你唬我', desc: '叩開仙門之後，回到松下找童子' },
  { id: 'windy', name: '風好大', desc: '在吊橋上被谷風吹下去' },
  { id: 'noisy', name: '吵死了', desc: '連續擊鼓十次' },
  { id: 'thunder', name: '天打雷劈', desc: '被天雷劈中十次', goal: 10, stat: 'thunder' },
  { id: 'dummy', name: '百煉', desc: '打木人樁一百下', goal: 100, stat: 'dummy' },
  { id: 'nine', name: '九霄', desc: '一口氣穿過井底的九個靈環，中途不落地' },
  { id: 'farshot', name: '一劍穿雲', desc: '在六十步外用劍氣射響靈鼓' },
  { id: 'glide', name: '御風而行', desc: '一次御劍飛行超過三十秒' },
  { id: 'disciples', name: '師兄師姐好', desc: '和仙宗裡每一位弟子說過話', stat: 'talked' },
  { id: 'poems', name: '製作者寫的詩', desc: '尋齊散落山中的五首詩', hidden: true },
];

/**
 * 懸崖底下：山谷裡每一道深谷（依 z 分段），加上雲海。
 * 掉下去重生時記一筆；十處都掉過 → 「懸崖下沒有奇遇」。
 */
export const CLIFFS: { id: string; name: string; z0: number; z1: number }[] = [
  { id: 'c1a', name: '銅鐘台前的深谷', z0: 49, z1: 64 },
  { id: 'c1b', name: '吊橋與斷崖石柱底下', z0: -6, z1: 34 },
  { id: 'c2a', name: '竹林前的山澗', z0: -108, z1: -100 },
  { id: 'c2b', name: '斬竹的山澗', z0: -137, z1: -125 },
  { id: 'c2c', name: '壁行岩脊底下', z0: -160, z1: -147 },
  { id: 'c2d', name: '靈燈底下', z0: -185, z1: -170 },
  { id: 'c3a', name: '棧道底下', z0: -232, z1: -214 },
  { id: 'c3b', name: '吊索橋與石林底下', z0: -253, z1: -232 },
  { id: 'c4a', name: '劍冢北邊的深谷', z0: -290, z1: -271 },
  { id: 'sea', name: '雲海', z0: 0, z1: 0 },
];

/** 掉下去的位置屬於哪一處懸崖（不在任何一處就回傳 null） */
export function cliffAt(z: number, inSea: boolean): string | null {
  if (inSea) return 'sea';
  for (const c of CLIFFS) if (c.id !== 'sea' && z > c.z0 && z < c.z1) return c.id;
  return null;
}
