// Паровозики: the deterministic simulator driven by the real
// time, the modern 3D renderer with the HTML HUD (default), the
// classic renderer (F2) and the overlay of both (F3), input and the PC speaker.
//
// URL parameters: ?view=modern|classic|overlay, ?seed=N, ?test=1 (the time
// does not run by itself: tests call window.__parovozyky.step(us)),
// ?birthday=1|0 (the greeting of 17 December on any day / never).
import { createSim, SIM_VERSION, type Sim, type SimEvent } from '@parovozyky/sim';
import { ModernRenderer, SWITCH_STYLES, type SwitchStyle, layoutFor, logicalToScreen, screenToLogical } from '@parovozyky/render';
import { Beeper } from './audio';
import { BirthdayGreeting, isBirthday } from './birthday';
import { BrowserFileStore } from './files';
import { Hud } from './hud';
import { attachInput, ME_LEFTPRESSED, ME_LEFTRELEASED, ME_RIGHTPRESSED, ME_RIGHTRELEASED } from './input';
import { PosterView } from './poster';
import { ClassicScreen } from './screen';
import { ReplayRecorder } from './replay';
import { Settings, loadSettings, saveSettings, type ViewMode } from './settings';
import { exportZip, importFiles } from './transfer';

const MAX_STEP_US = 100_000;

interface Game {
  sim: Sim;
  files: BrowserFileStore;
  target: number;
  replay: ReplayRecorder;
}

declare global {
  interface Window {
    /** for tests and debugging */
    __parovozyky?: {
      game: () => Game | null;
      version: string;
      mode: () => ViewMode;
      setMode: (m: ViewMode) => void;
      renderer: () => ModernRenderer | null;
      stats: { frames: number; renderMs: number };
      /** stop advancing the simulation with the real time */
      paused: boolean;
      /** advance the virtual time (test mode) and draw a frame */
      /** advances the virtual time; `render: false` skips drawing (fast multi-step advances) */
      step: (us: number, render?: boolean) => void;
      restart: () => void;
      /** the replay of the current session (JSON scenario) */
      exportReplay: () => string;
    };
  }
}

const params = new URLSearchParams(location.search);
const TEST_MODE = params.get('test') === '1';

async function boot(): Promise<void> {
  const root = document.getElementById('app')!;
  root.innerHTML = '';
  const gl = document.createElement('canvas');
  gl.id = 'gl';
  const classic = document.createElement('canvas');
  classic.id = 'screen';
  const field = document.createElement('div');
  field.id = 'field';
  const overlay = document.createElement('div');
  overlay.id = 'overlay';
  overlay.hidden = true;
  // the game name over the original pictures: the banner of the loading
  // screen and the status bar of the classic view
  // the title picture (Lviv station) over the original poster: it follows the
  // poster in video memory (shown on the loading screen, slides away after it)
  const posterBox = document.createElement('div');
  posterBox.id = 'poster';
  posterBox.hidden = true;
  let poster: PosterView | null = null;
  const brandStatus = document.createElement('div');
  brandStatus.className = 'brand brand-status';
  brandStatus.textContent = 'Паровозики';
  root.append(gl, classic, posterBox, brandStatus, field, overlay);

  const settings = loadSettings();
  const view = params.get('view');
  if (view === 'classic' || view === 'overlay' || view === 'modern') settings.view = view;

  const screen = new ClassicScreen(classic);
  let modern: ModernRenderer | null = null;
  try {
    modern = new ModernRenderer(gl, { shadows: settings.shadows });
    const sw = params.get('switches');
    if (sw && SWITCH_STYLES.includes(sw as SwitchStyle)) modern.switchStyle = sw as SwitchStyle;
  } catch (e) {
    console.warn('WebGL is not available, using the classic renderer', e);
  }
  const mode = () => (modern ? settings.view : 'classic');
  const beeper = new Beeper();
  beeper.muted = !settings.sound;
  const files = await BrowserFileStore.open();
  let game: Game | null = null;
  const stats = { frames: 0, renderMs: 0 };
  let pointer: { x: number; y: number } | null = null;

  const layout = () => layoutFor(root.clientWidth, root.clientHeight);
  const place = () => {
    const l = layout();
    modern?.resize(l.width, l.height);
    // the classic 640x350 picture and the HUD cover exactly the logical field
    const tl = logicalToScreen(l, 0, 0);
    const br = logicalToScreen(l, 640, 350);
    for (const e of [classic, field, posterBox])
      Object.assign(e.style, { left: `${tl.x}px`, top: `${tl.y}px`, width: `${br.x - tl.x}px`, height: `${br.y - tl.y}px` });
    const rect = (e: HTMLElement, x1: number, y1: number, x2: number, y2: number) => {
      const a = logicalToScreen(l, x1, y1);
      const b = logicalToScreen(l, x2, y2);
      Object.assign(e.style, { left: `${a.x}px`, top: `${a.y}px`, width: `${b.x - a.x}px`, height: `${b.y - a.y}px`, fontSize: `${(b.y - a.y) * 0.62}px` });
    };
    rect(brandStatus, 0, 335, 640, 350); // the copyright line of the status bar
    brandStatus.style.fontSize = `${((br.y - tl.y) / 350) * 11}px`;
    field.style.setProperty("--u", String((br.x - tl.x) / 640));
  };
  new ResizeObserver(place).observe(root);
  place();

  const now = () => (game ? Math.max(game.target, game.sim.now) : 0);
  const sendMouse = (flags: number, buttons: number, x: number, y: number) => {
    if (!game || game.sim.halted) return;
    const t = now();
    game.replay.mouse(t, flags, buttons, x, y);
    game.sim.pushInput({ t, type: 'mouse', flags, buttons, x, y });
  };
  const sendKey = (scancode: number, down: boolean) => {
    if (!game || game.sim.halted) return;
    const t = now();
    game.replay.key(t, scancode, down);
    game.sim.pushInput({ t, type: 'key', scancode, down });
  };

  const hud = new Hud({
    key: (sc) => {
      sendKey(sc, true);
      sendKey(sc, false);
    },
    click: (x, y, button) => {
      sendMouse(0, 0, x, y);
      if (button === 'left') {
        sendMouse(ME_LEFTPRESSED, 1, x, y);
        sendMouse(ME_LEFTRELEASED, 0, x, y);
      } else {
        sendMouse(ME_RIGHTPRESSED, 2, x, y);
        sendMouse(ME_RIGHTRELEASED, 0, x, y);
      }
    },
  });
  field.append(hud.root);

  // the same presentation clock as draw(): virtual in test mode
  const onEvent = (e: SimEvent) => modern?.onEvent(e as never, TEST_MODE && game ? game.target / 1000 : performance.now());

  const newGame = () => {
    overlay.textContent = '';
    overlay.hidden = true;
    const seedParam = params.get('seed');
    const seed = seedParam !== null ? Number(seedParam) & 0xffff : (Date.now() ^ (Math.random() * 0x10000)) & 0xffff;
    beeper.silence();
    game = {
      files,
      target: 0,
      replay: new ReplayRecorder(seed, settings.playerName, files, files.userFiles()),
      sim: createSim({
        seed,
        files,
        playerName: settings.playerName,
        video: true,
        ubPolicy: 'recover',
        onEvent,
        onSound: (freq, t) => beeper.set(freq, (t - (game?.target ?? t)) / 1e6),
      }),
    };
  };
  newGame();

  const toolbar = new Settings(settings, {
    changed: (what) => {
      saveSettings(settings);
      beeper.muted = !settings.sound;
      if (!settings.sound) beeper.silence();
      if (what === 'shadows') modern?.setShadows(settings.shadows);
      // the player name is a command line argument of the original game:
      // it takes effect when the game starts again
      if (what === 'playerName') newGame();
    },
    exportReplay: () => {
      if (!game) return;
      const json = game.replay.export(game.sim.now, SIM_VERSION);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      a.download = `parovozyky-${JSON.parse(json).name}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
    importFiles: (list) => importPlayerFiles(list),
    exportSaves: () => {
      const names = files.userFiles();
      if (!names.length) return 0;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([exportZip(files, names).slice()], { type: 'application/zip' }));
      a.download = 'parovozyky-saves.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return names.length;
    },
    fullscreen: () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void root.requestFullscreen?.();
    },
  });
  root.append(toolbar.root);

  // saved games and records from the computer (the original game, the reSL
  // web version, another browser): the settings panel or a drop on the page
  async function importPlayerFiles(list: File[]) {
    const read = await Promise.all(list.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())] as [string, Uint8Array]));
    const report = await importFiles(files, read);
    // the start level is read when the main menu is drawn: not in the middle of a game
    const sc = game?.sim.world.video.screen;
    if (report.records && sc !== 'game') newGame();
    return report;
  }
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    const list = Array.from(e.dataTransfer?.files ?? []);
    if (!list.length) return;
    e.preventDefault();
    void importPlayerFiles(list).then((r) => toolbar.showReport(toolbar.open(), r));
  });
  for (const t of ['pointerdown', 'pointerup', 'pointermove'])
    for (const e of [toolbar.root, overlay]) e.addEventListener(t, (ev) => ev.stopPropagation());

  let posterState: 'shown' | 'sliding' | 'off' = 'off';
  const draw = (nowMs: number) => {
    if (!game) return;
    const sim = game.sim;
    const sc = sim.world.video.screen;
    // pictures of the original (loading screen, game over) stay classic
    const fieldScreen = sc === 'game' || sc === 'menu' || sc === 'archive' || sc === 'manual' || sc === 'records';
    const m = mode();
    const show3d = m !== 'classic' && fieldScreen && modern !== null;
    gl.style.visibility = show3d ? 'visible' : 'hidden';
    const showClassic = !show3d || m === 'overlay';
    classic.style.visibility = showClassic ? 'visible' : 'hidden';
    classic.style.opacity = m === 'overlay' && show3d ? '0.45' : '1';
    field.style.visibility = show3d && m === 'modern' && !sim.halted ? 'visible' : 'hidden';
    root.classList.toggle('modern', show3d && m === 'modern');
    if (show3d) {
      const t0 = performance.now();
      modern!.pointer = pointer;
      modern!.render(sim, nowMs);
      stats.renderMs += performance.now() - t0;
      stats.frames++;
    }
    if (showClassic) screen.draw(sim, false);
    // the poster is in video memory from the loading screen until the screen
    // shift that follows it ends (frame origin back at 0)
    const v = sim.world.video;
    if (sc === 'loading') posterState = 'shown';
    else if (posterState === 'shown' && v.frameOriginY === 350) posterState = 'sliding';
    else if (posterState === 'sliding' && v.frameOriginY === 0) posterState = 'off';
    const posterOn = posterState !== 'off' && showClassic && !sim.halted;
    posterBox.hidden = !posterOn;
    if (posterOn) {
      posterBox.style.opacity = classic.style.opacity;
      const shift = posterState === 'sliding' ? Math.min(v.lineCompare, 350) : 0;
      if (!poster) {
        poster = new PosterView();
        Object.assign(poster.root.style, { position: 'absolute', inset: '0' });
        posterBox.append(poster.root);
      }
      poster.root.style.transform = `translateY(${(shift / 350) * 100}%)`;
      poster.update(nowMs);
    }
    brandStatus.hidden = !(showClassic && fieldScreen && !sim.world.video.statusText && !sim.halted) || posterOn;
    if (show3d && m === 'modern') hud.update(sim);
    birthday?.setAmbient(!birthday.open && (sc === 'loading' || sc === 'menu') && !sim.halted);
    const h = sim.halted;
    if (h && overlay.hidden) {
      beeper.silence();
      overlay.hidden = false;
      overlay.innerHTML = '';
      const msg = document.createElement('p');
      msg.textContent = h.reason === 'exit' ? 'Bye!' : `The game stopped: ${h.reason} ${h.detail}`;
      const btn = document.createElement('button');
      btn.textContent = 'Play again';
      btn.onclick = newGame;
      overlay.append(msg, btn);
    }
  };

  window.__parovozyky = {
    game: () => game,
    version: SIM_VERSION,
    mode,
    setMode: (v) => {
      settings.view = v;
    },
    renderer: () => modern,
    stats,
    paused: TEST_MODE,
    step: (us, render = true) => {
      if (!game) return;
      game.target += us;
      game.sim.advanceTo(game.target);
      if (render) draw(game.target / 1000);
    },
    restart: newGame,
    exportReplay: () => (game ? game.replay.export(game.sim.now, SIM_VERSION) : ''),
  };

  // 17 December: the greeting card; the game waits under it
  const api = window.__parovozyky!;
  const birthday = isBirthday(new Date(), params, TEST_MODE)
    ? new BirthdayGreeting(() => {
        api.paused = TEST_MODE;
        beeper.start();
      })
    : null;
  if (birthday) {
    api.paused = true;
    root.append(birthday.root);
  }

  window.addEventListener('keydown', (e) => {
    if (e.code === 'F2') {
      settings.view = settings.view === 'classic' ? 'modern' : 'classic';
      e.preventDefault();
    } else if (e.code === 'F3') {
      settings.view = settings.view === 'overlay' ? 'modern' : 'overlay';
      e.preventDefault();
    }
  });

  attachInput(
    root,
    {
      gesture: () => beeper.start(),
      mouse: (flags, buttons, x, y) => {
        pointer = { x, y };
        sendMouse(flags, buttons, x, y);
      },
      key: sendKey,
    },
    (px, py) => screenToLogical(layout(), px, py),
  );

  let last = performance.now();
  // a weak or software GPU: when 3D frames stay slow, drop the small decorations
  // (grass, flowers) once, so the game keeps its real-time pace
  let slowFrames = 0;
  const frame = (nowMs: number) => {
    const interval = nowMs - last;
    const dt = Math.min(interval * 1000, MAX_STEP_US);
    last = nowMs;
    if (!TEST_MODE && modern && modern.detail > 0 && gl.style.visibility === 'visible' && !document.hidden) {
      slowFrames = interval > 45 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
      if (slowFrames > 20) {
        modern.detail = 0;
        console.info('Паровозики: slow frames, the small decorations are off');
      }
    }
    if (game && !document.hidden && !window.__parovozyky!.paused) {
      game.target += dt;
      game.sim.advanceTo(game.target);
    }
    if (!TEST_MODE) draw(nowMs);
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

void boot();
