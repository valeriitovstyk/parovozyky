// The birthday greeting: on 17 December the game opens with a bright card and
// animated fireworks; after the card is closed the fireworks go on over the
// loading screen and the main menu. Presentation only: the simulator is not
// touched (the game waits, paused, under the card).
//
// URL parameters: ?birthday=1 shows it on any day, ?birthday=0 never.

const BIRTHDAY_MONTH = 11; // December
const BIRTHDAY_DAY = 17;

/** is the greeting shown: the local date is 17 December (not in test mode), or it is forced */
export function isBirthday(date: Date, params: URLSearchParams, testMode = false): boolean {
  const forced = params.get('birthday');
  if (forced === '1') return true;
  if (forced === '0' || testMode) return false;
  return date.getMonth() === BIRTHDAY_MONTH && date.getDate() === BIRTHDAY_DAY;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** remaining life, 1..0 */
  life: number;
  decay: number;
  hue: number;
  size: number;
  drag: number;
  gravity: number;
  twinkle: boolean;
}

interface Rocket {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetY: number;
  hue: number;
}

const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** fireworks on a transparent canvas (sizes are in CSS pixels) */
class Fireworks {
  readonly canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!;
  private sparks: Spark[] = [];
  private rockets: Rocket[] = [];
  private w = 0;
  private h = 0;
  private nextLaunch = 0;
  /** rockets per second */
  rate = 2.2;

  resize(w: number, h: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.g.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  clear(): void {
    this.sparks.length = 0;
    this.rockets.length = 0;
    this.g.clearRect(0, 0, this.w, this.h);
  }

  private launch(): void {
    const x = rnd(0.1, 0.9) * this.w;
    const targetY = rnd(0.12, 0.5) * this.h;
    // the speed that reaches the target height under the rocket gravity
    const vy = -Math.sqrt(2 * 260 * (this.h - targetY));
    this.rockets.push({ x, y: this.h, vx: rnd(-30, 30), vy, targetY, hue: rnd(0, 360) });
  }

  private burst(r: Rocket): void {
    const unit = Math.min(this.w, this.h) / 600;
    const kind = Math.floor(rnd(0, 5));
    const n = kind === 1 ? 70 : kind === 4 ? 46 : 110;
    for (let i = 0; i < n; ++i) {
      let a = rnd(0, TAU);
      let speed = rnd(60, 250) * unit;
      let hue = r.hue + rnd(-14, 14);
      let gravity = 90;
      let decay = rnd(0.55, 0.9);
      let dx = Math.cos(a);
      let dy = Math.sin(a);
      if (kind === 1) {
        // a ring
        a = (i / n) * TAU;
        speed = 210 * unit;
        dx = Math.cos(a);
        dy = Math.sin(a);
      } else if (kind === 2) {
        // two colours
        if (i % 2) hue = r.hue + 150;
      } else if (kind === 3) {
        // a golden willow
        hue = rnd(38, 52);
        gravity = 150;
        decay = rnd(0.35, 0.55);
        speed *= 0.8;
      } else if (kind === 4) {
        // a heart
        const t = (i / n) * TAU;
        dx = (16 * Math.sin(t) ** 3) / 17;
        dy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17;
        speed = 190 * unit;
        hue = rnd(335, 358);
        gravity = 50;
      }
      this.sparks.push({
        x: r.x,
        y: r.y,
        vx: dx * speed,
        vy: dy * speed,
        life: 1,
        decay,
        hue,
        size: rnd(1.4, 2.6) * Math.max(1, unit),
        drag: kind === 3 ? 1.1 : 1.7,
        gravity,
        twinkle: Math.random() < 0.3,
      });
    }
  }

  /** advances the animation by `dt` seconds and draws it; `launching: false` lets the sky burn out */
  frame(dt: number, launching: boolean): void {
    const g = this.g;
    dt = Math.min(dt, 0.05);
    // fade what is drawn: the trails
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = `rgba(0,0,0,${Math.min(1, dt * 9)})`;
    g.fillRect(0, 0, this.w, this.h);
    g.globalCompositeOperation = 'lighter';

    if (launching) {
      this.nextLaunch -= dt;
      while (this.nextLaunch <= 0) {
        this.launch();
        if (Math.random() < 0.3) this.launch();
        this.nextLaunch += rnd(0.5, 1.5) / this.rate;
      }
    }

    for (let i = this.rockets.length - 1; i >= 0; --i) {
      const r = this.rockets[i];
      const px = r.x;
      const py = r.y;
      r.vy += 260 * dt;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      g.strokeStyle = `hsla(${r.hue},100%,85%,0.9)`;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(px, py);
      g.lineTo(r.x, r.y);
      g.stroke();
      if (r.vy >= -20 || r.y <= r.targetY) {
        this.burst(r);
        this.rockets.splice(i, 1);
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; --i) {
      const s = this.sparks[i];
      s.life -= s.decay * dt;
      if (s.life <= 0) {
        this.sparks[i] = this.sparks[this.sparks.length - 1];
        this.sparks.pop();
        continue;
      }
      const k = Math.exp(-s.drag * dt);
      s.vx *= k;
      s.vy = s.vy * k + s.gravity * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      const a = s.twinkle ? s.life * (0.4 + 0.6 * Math.random()) : s.life;
      g.fillStyle = `hsla(${s.hue},100%,${55 + 30 * s.life}%,${a})`;
      g.beginPath();
      g.arc(s.x, s.y, s.size * (0.5 + 0.5 * s.life), 0, TAU);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  }

  get idle(): boolean {
    return this.sparks.length === 0 && this.rockets.length === 0;
  }
}

const BALLOONS = ['#ff4d6d', '#ffd23f', '#3ddc97', '#4dabf7', '#c77dff', '#ff922b'];

/** a little steam train that carries balloons */
function trainSvg(): string {
  const wheel = (x: number, r = 13) =>
    `<g class="bd-wheel" style="transform-origin:${x}px ${128 - r}px"><circle cx="${x}" cy="${128 - r}" r="${r}" fill="#2b2b3a" stroke="#fff" stroke-width="3"/><path d="M${x - r + 3} ${128 - r}H${x + r - 3}M${x} ${128 - 2 * r + 3}V${125}" stroke="#fff" stroke-width="2.5"/></g>`;
  const balloon = (x: number, y: number, c: string, i: number) =>
    `<g class="bd-balloon" style="animation-delay:${-i * 0.45}s;transform-origin:${x}px 78px"><path d="M${x} 78Q${x + 5} ${(y + 78) / 2} ${x} ${y + 17}" stroke="#fff" stroke-width="1.5" fill="none"/><ellipse cx="${x}" cy="${y}" rx="13" ry="17" fill="${c}"/><ellipse cx="${x - 4}" cy="${y - 6}" rx="3" ry="5" fill="#fff" opacity=".55"/></g>`;
  const wagon = (x: number, c: string, i: number) =>
    `<rect x="${x - 8}" y="104" width="10" height="5" fill="#2b2b3a"/>${balloon(x + 22, 34, BALLOONS[i], i)}${balloon(x + 48, 20, BALLOONS[i + 1], i + 1)}${balloon(x + 72, 38, BALLOONS[i + 2], i + 2)}<rect x="${x}" y="78" width="94" height="34" rx="6" fill="${c}" stroke="#fff" stroke-width="3"/>${wheel(x + 22)}${wheel(x + 72)}`;
  return `<svg class="bd-train" viewBox="0 0 470 140" aria-hidden="true">
<rect x="0" y="128" width="470" height="5" rx="2" fill="#cfd8ff"/>
${wagon(14, '#3ddc97', 0)}${wagon(122, '#4dabf7', 3)}
<rect x="230" y="104" width="10" height="5" fill="#2b2b3a"/>
<g class="bd-smoke"><circle cx="378" cy="30" r="9"/><circle cx="366" cy="14" r="12"/><circle cx="348" cy="2" r="15"/></g>
<rect x="240" y="50" width="66" height="62" rx="6" fill="#ff4d6d" stroke="#fff" stroke-width="3"/>
<rect x="252" y="60" width="42" height="24" rx="3" fill="#ffe9a8" stroke="#fff" stroke-width="2"/>
<rect x="234" y="42" width="78" height="10" rx="4" fill="#ffd23f" stroke="#fff" stroke-width="2"/>
<rect x="304" y="72" width="104" height="40" rx="18" fill="#ff7b00" stroke="#fff" stroke-width="3"/>
<rect x="368" y="44" width="20" height="30" fill="#2b2b3a" stroke="#fff" stroke-width="3"/>
<rect x="362" y="38" width="32" height="9" rx="3" fill="#ffd23f" stroke="#fff" stroke-width="2"/>
<circle cx="336" cy="70" r="8" fill="#ffd23f" stroke="#fff" stroke-width="2"/>
<path d="M408 100l34 24h-34z" fill="#ffd23f" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
<circle cx="404" cy="88" r="6" fill="#fff8c4"/>
${wheel(268, 18)}${wheel(330)}${wheel(374)}
</svg>`;
}

export class BirthdayGreeting {
  readonly root = document.createElement('div');
  private card = document.createElement('div');
  private badge = document.createElement('div');
  private fireworks = new Fireworks();
  private cardOpen = true;
  private ambient = false;
  private last = 0;
  private running = false;
  private swallowKeyUp = new Set<string>();

  /** `dismissed` is called when the player closes the card */
  constructor(private dismissed: () => void) {
    this.root.id = 'birthday';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'З днем народження, тато!');
    const sky = document.createElement('div');
    sky.className = 'bd-sky';
    this.fireworks.canvas.className = 'bd-fireworks';

    const flags = Array.from({ length: 14 }, (_, i) => `<i style="--c:${BALLOONS[i % BALLOONS.length]};--i:${i}"></i>`).join('');
    const letters = (text: string, from: number) =>
      Array.from(text, (ch, i) => (ch === ' ' ? ' ' : `<span style="--i:${from + i}">${ch}</span>`)).join('');
    this.card.className = 'bd-card';
    this.card.innerHTML = `
<div class="bd-flags">${flags}</div>
<div class="bd-date">17 грудня</div>
<h1 class="bd-title"><span class="bd-line">${letters('З днем народження,', 0)}</span><span class="bd-line bd-dad">${letters('тато!', 18)}</span></h1>
${trainSvg()}
<div class="bd-hint">Натисніть, щоб грати</div>`;

    this.badge.className = 'bd-badge';
    this.badge.textContent = '🎉 З днем народження, тато! 🎉';
    this.badge.hidden = true;
    this.root.append(sky, this.fireworks.canvas, this.card, this.badge);

    // the card takes the input: nothing reaches the game under it
    for (const t of ['pointerdown', 'pointerup', 'pointermove', 'wheel', 'contextmenu'])
      this.root.addEventListener(t, (e) => {
        if (this.cardOpen) e.stopPropagation();
      });
    this.root.addEventListener('click', () => this.dismiss());
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.cardOpen || e.metaKey || e.ctrlKey || e.altKey) return;
        e.stopPropagation();
        this.swallowKeyUp.add(e.code);
        if (!e.repeat && e.key.length > 0 && !/^F\d+$/.test(e.key)) this.dismiss();
      },
      true,
    );
    window.addEventListener(
      'keyup',
      (e) => {
        if (this.swallowKeyUp.delete(e.code)) e.stopPropagation();
      },
      true,
    );
    new ResizeObserver(() => this.fit()).observe(this.root);
    this.start();
  }

  get open(): boolean {
    return this.cardOpen;
  }

  private fit(): void {
    this.fireworks.resize(this.root.clientWidth, this.root.clientHeight);
  }

  private dismiss(): void {
    if (!this.cardOpen) return;
    this.cardOpen = false;
    this.root.classList.add('bd-closed');
    this.dismissed();
  }

  /** after the card: the fireworks are shown over the loading screen and the main menu only */
  setAmbient(on: boolean): void {
    if (this.ambient === on) return;
    this.ambient = on;
    this.badge.hidden = !on;
    this.root.classList.toggle('bd-ambient', on);
    if (on) this.start();
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      const launching = this.cardOpen || this.ambient;
      this.fireworks.rate = this.cardOpen ? 2.2 : 1.1;
      this.fit();
      this.fireworks.frame((now - this.last) / 1000, launching && !document.hidden);
      this.last = now;
      if (!launching && this.fireworks.idle) {
        this.fireworks.clear();
        this.running = false;
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
