/** 詩箋的一頁（彩蛋：製作者寫的詩） */
export interface PoemPage {
  /** 左上角的標籤：在哪裡讀到的 */
  tag: string;
  title: string;
  lines: string[];
  /** 落「尋隱」印（詩箋）；石碑上的不落 */
  seal?: boolean;
  /** 底下一排五個題目：讀過的蓋成朱印；fresh = 這次才讀到 */
  marks?: { title: string; found: boolean; fresh?: boolean }[];
  markLabel?: string;
}

/** 介面：互動提示、教學提示、小通知、對話框、詩箋、章節字卡、墨暈轉場 */
export class Hud {
  private promptEl = document.getElementById('prompt')!;
  private hintEl = document.getElementById('hint')!;
  private toastEl = document.getElementById('toast')!;
  private dlgEl = document.getElementById('dialogue')!;
  private dlgName = document.getElementById('dialogue-name')!;
  private dlgText = document.getElementById('dialogue-text')!;
  private cardEl = document.getElementById('chapter-card')!;
  private wipeEl = document.getElementById('ink-wipe')!;
  private hintTimer = 0;
  private toastTimer = 0;
  private dlgLines: string[] = [];
  private dlgIndex = 0;
  private dlgDone: (() => void) | undefined;
  private typed = 0;
  private typeAcc = 0;
  onAdvance: (() => void) | null = null;

  get dialogueOpen() { return this.dlgLines.length > 0; }

  setPrompt(text: string | null) {
    if (text) {
      this.promptEl.textContent = text;
      this.promptEl.classList.add('show');
    } else this.promptEl.classList.remove('show');
  }

  hint(text: string, seconds = 5) {
    this.hintEl.textContent = text;
    this.hintEl.classList.add('show');
    this.hintTimer = seconds;
  }

  toast(text: string) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    this.toastTimer = 2.4;
  }

  private achEl = document.getElementById('achieve')!;
  private achQueue: [string, string][] = [];
  private achT = 0;

  /** 成就達成的通知（右上角，一個一個排隊顯示） */
  achievement(name: string, desc: string) {
    this.achQueue.push([name, desc]);
    if (this.achT <= 0) this.nextAchievement();
  }

  private nextAchievement() {
    const next = this.achQueue.shift();
    if (!next) { this.achEl.classList.remove('show'); return; }
    document.getElementById('achieve-name')!.textContent = next[0];
    document.getElementById('achieve-desc')!.textContent = next[1];
    this.achEl.classList.remove('show');
    void this.achEl.offsetWidth;
    this.achEl.classList.add('show');
    this.achT = 4.2;
  }

  /** 成就清單 */
  showAchievements(items: { name: string; desc: string; done: boolean; progress?: string }[]) {
    const list = document.getElementById('achieve-list')!;
    list.innerHTML = '';
    for (const it of items) {
      const li = document.createElement('li');
      li.className = 'achieve-item' + (it.done ? ' done' : '');
      const seal = document.createElement('span');
      seal.className = 'achieve-stamp';
      seal.textContent = it.done ? '成' : '';
      const text = document.createElement('div');
      const name = document.createElement('b');
      name.textContent = it.name;
      const desc = document.createElement('small');
      desc.textContent = it.desc + (it.progress && !it.done ? `（${it.progress}）` : '');
      text.append(name, desc);
      li.append(seal, text);
      list.appendChild(li);
    }
    const done = items.filter((i) => i.done).length;
    document.getElementById('achieve-count')!.textContent = `已達成 ${done} ／ ${items.length}`;
    document.getElementById('achieve-screen')!.classList.remove('hidden');
  }

  hideAchievements() {
    document.getElementById('achieve-screen')!.classList.add('hidden');
  }

  private lockEl = document.getElementById('lock')!;
  private helpEl = document.getElementById('help')!;
  private endingEl = document.getElementById('ending-screen')!;

  /** 劍氣鎖定框：螢幕座標（px）；null = 沒有鎖定 */
  setLock(x: number | null, y = 0) {
    if (x === null) { this.lockEl.classList.remove('show'); return; }
    this.lockEl.classList.add('show');
    this.lockEl.style.transform = `translate(${x}px, ${y}px)`;
  }

  setHelp(text: string) {
    if (this.helpEl.textContent !== text) this.helpEl.textContent = text;
  }

  /** 結局畫面 */
  showEnding(on: boolean) {
    this.endingEl.classList.toggle('hidden', !on);
    document.getElementById('hud')!.classList.toggle('hidden', on);
    if (on) {
      this.endingEl.classList.remove('show');
      void this.endingEl.offsetWidth;
      this.endingEl.classList.add('show');
    }
  }

  private energyEl = document.getElementById('energy')!;
  private energyFill = document.getElementById('energy-fill')!;
  private btEl = document.getElementById('breakthrough')!;

  setEnergy(frac: number, visible: boolean) {
    this.energyEl.classList.toggle('hidden', !visible);
    this.energyFill.style.width = `${Math.round(frac * 100)}%`;
  }

  /** 靈力不足：靈力條抖一下 */
  energyLow() {
    this.energyEl.classList.remove('low');
    void this.energyEl.offsetWidth;
    this.energyEl.classList.add('low');
  }

  breakthrough(html: string, seconds = 3.5) {
    this.btEl.innerHTML = html;
    this.btEl.classList.add('show');
    window.setTimeout(() => this.btEl.classList.remove('show'), seconds * 1000);
  }

  card(text: string, seconds = 3.2) {
    this.cardEl.innerHTML = text;
    this.cardEl.classList.add('show');
    window.setTimeout(() => this.cardEl.classList.remove('show'), seconds * 1000);
  }

  dialogue(name: string, lines: string[], onDone?: () => void) {
    this.dlgLines = lines;
    this.dlgIndex = 0;
    this.dlgDone = onDone;
    this.dlgName.textContent = name;
    this.dlgEl.classList.add('show');
    this.startLine();
  }

  private startLine() {
    this.typed = 0;
    this.typeAcc = 0;
    this.dlgText.textContent = '';
  }

  /** 按 E／空白鍵／左鍵：打字中 → 直接顯示整句；否則下一句 */
  advance() {
    if (!this.dialogueOpen) return;
    const line = this.dlgLines[this.dlgIndex];
    if (this.typed < line.length) {
      this.typed = line.length;
      this.dlgText.textContent = line;
      return;
    }
    this.dlgIndex++;
    this.onAdvance?.();
    if (this.dlgIndex >= this.dlgLines.length) {
      this.dlgLines = [];
      this.dlgEl.classList.remove('show');
      const cb = this.dlgDone;
      this.dlgDone = undefined;
      cb?.();
    } else this.startLine();
  }

  // ── 詩箋：直書的詩，一列一列浮現；E／空白鍵：浮現中 → 直接顯示整首，否則翻下一頁／收起 ──
  private poemEl = document.getElementById('poem')!;
  private poemTag = document.getElementById('poem-tag')!;
  private poemText = document.getElementById('poem-text')!;
  private poemSeal = document.getElementById('poem-seal')!;
  private poemMarks = document.getElementById('poem-marks')!;
  private poemMore = document.getElementById('poem-more')!;
  private poemPages: PoemPage[] = [];
  private poemIndex = 0;
  private poemDone: (() => void) | undefined;
  private poemInk = 0;

  get poemOpen() { return this.poemPages.length > 0; }

  showPoem(pages: PoemPage[], onDone?: () => void) {
    if (!pages.length) return;
    this.poemPages = pages;
    this.poemIndex = 0;
    this.poemDone = onDone;
    this.renderPoem();
    this.poemEl.classList.add('show');
  }

  private renderPoem() {
    const pg = this.poemPages[this.poemIndex];
    this.poemEl.classList.remove('inked');
    this.poemTag.textContent = pg.tag;
    this.poemText.replaceChildren();
    [pg.title, ...pg.lines].forEach((text, i) => {
      const s = document.createElement('span');
      s.className = i === 0 ? 'poem-title' : 'poem-line';
      s.textContent = text;
      s.style.setProperty('--i', String(i));
      this.poemText.appendChild(s);
    });
    // 印：等最後一句浮現才蓋下去
    this.poemSeal.classList.toggle('hidden', !pg.seal);
    this.poemSeal.classList.remove('go');
    void this.poemSeal.offsetWidth;
    this.poemSeal.style.setProperty('--d', `${0.6 + pg.lines.length * 0.28}s`);
    this.poemSeal.classList.add('go');
    this.poemMarks.replaceChildren();
    if (pg.marks) {
      if (pg.markLabel) {
        const l = document.createElement('span');
        l.className = 'poem-mark-label';
        l.textContent = pg.markLabel;
        this.poemMarks.appendChild(l);
      }
      for (const m of pg.marks) {
        const c = document.createElement('span');
        c.className = 'poem-mark' + (m.found ? ' found' : '') + (m.fresh ? ' fresh' : '');
        c.textContent = m.title;
        this.poemMarks.appendChild(c);
      }
    }
    const n = this.poemPages.length;
    this.poemMore.textContent = this.poemIndex < n - 1 ? `E／空白鍵　下一首（${this.poemIndex + 1}／${n}）` : 'E／空白鍵　收起';
    this.poemInk = 1.2 + pg.lines.length * 0.28;
  }

  advancePoem() {
    if (!this.poemOpen) return;
    if (this.poemInk > 0) {
      this.poemInk = 0;
      this.poemEl.classList.add('inked');
      return;
    }
    this.poemIndex++;
    this.onAdvance?.();
    if (this.poemIndex >= this.poemPages.length) {
      this.poemPages = [];
      this.poemEl.classList.remove('show');
      const cb = this.poemDone;
      this.poemDone = undefined;
      cb?.();
    } else this.renderPoem();
  }

  /** 墨暈轉場：墨團漲滿畫面 → 呼叫 mid → 退開 */
  inkWipe(mid: () => void) {
    this.wipeEl.classList.remove('out', 'in');
    void this.wipeEl.offsetWidth; // 強制重排，讓動畫從頭開始
    this.wipeEl.classList.add('in');
    window.setTimeout(() => {
      mid();
      this.wipeEl.classList.remove('in');
      this.wipeEl.classList.add('out');
    }, 520);
  }

  update(dt: number) {
    if (this.poemInk > 0) this.poemInk -= dt;
    if (this.achT > 0) {
      this.achT -= dt;
      if (this.achT <= 0) this.nextAchievement();
    }
    if (this.hintTimer > 0) {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) this.hintEl.classList.remove('show');
    }
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.classList.remove('show');
    }
    if (this.dialogueOpen) {
      const line = this.dlgLines[this.dlgIndex];
      if (this.typed < line.length) {
        this.typeAcc += dt * 28;
        const n = Math.min(line.length, Math.floor(this.typeAcc));
        if (n !== this.typed) {
          this.typed = n;
          this.dlgText.textContent = line.slice(0, n);
        }
      }
    }
  }
}
