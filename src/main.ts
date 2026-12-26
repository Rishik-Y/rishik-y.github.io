import './style.css';
import { resume, stationMeta, stationOrder } from './data/resume';
import type { StationId } from './data/resume';
import { Renderer } from './render';
import { Simulation } from './sim/sim';
import type { Keys } from './sim/sim';
import { stationContaining } from './sim/map';
import { renderPlain, renderSection, sectionTitle } from './ui/sections';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

const sim = new Simulation();
const canvas = $<HTMLCanvasElement>('view');
const renderer = new Renderer(canvas, sim);

document.title = `${resume.name} - Portfolio`;
$('brandName').textContent = resume.name;
$('brandTitle').textContent = resume.shortTitle;

/* ---------- Drawer ---------- */
const drawer = $('drawer');
const drawerBody = $('drawerBody');
let openId: StationId | null = null;

function openStation(id: StationId): void {
  openId = id;
  $('drawerTitle').textContent = `${stationMeta[id].icon} ${sectionTitle(id)}`;
  drawerBody.innerHTML = renderSection(id);
  drawerBody.scrollTop = 0;
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  renderer.viewShiftTarget = window.innerWidth > 900 ? -Math.min(440, window.innerWidth * 0.4) / 2 : 0;
}

function closeDrawer(): void {
  openId = null;
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
  renderer.viewShiftTarget = 0;
}

$('drawerClose').addEventListener('click', closeDrawer);
document.addEventListener('pointerdown', (e) => {
  if (!openId) return;
  const t = e.target as HTMLElement;
  if (drawer.contains(t) || t.closest('#chips')) return;
  closeDrawer();
});

sim.onDock = (id) => openStation(id);

/* ---------- Dispatch ---------- */
function dispatch(id: StationId): void {
  const st = sim.map.stations.find((s) => s.id === id);
  if (!st) return;
  if (sim.mode === 'DOCKED' && sim.currentStation === id) {
    openStation(id);
    return;
  }
  if ((sim.mode === 'PLANNING' || sim.mode === 'TRACKING') && sim.goalStation === id) return;
  sim.setGoal(st.x, st.y, id);
}

renderer.onTap = (sx, sy) => {
  const w = renderer.minimapToWorld(sx, sy) ?? renderer.screenToWorld(sx, sy);
  const st = stationContaining(sim.map, w.x, w.y);
  if (st) dispatch(st.id);
  else sim.setGoal(w.x, w.y, null);
};

/* ---------- Chips ---------- */
const chips = $('chips');
const chipEls = new Map<StationId, HTMLElement>();
for (const id of stationOrder) {
  const wrap = document.createElement('span');
  wrap.className = 'chip';
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'chip-main';
  main.dataset.id = id;
  main.textContent = `${String(stationOrder.indexOf(id)).padStart(2, '0')} ${stationMeta[id].label}`;
  main.title = `Drive to ${stationMeta[id].label} (double-click to open now)`;
  main.addEventListener('click', () => dispatch(id));
  main.addEventListener('dblclick', () => openStation(id));
  const open = document.createElement('button');
  open.type = 'button';
  open.className = 'chip-open';
  open.textContent = stationMeta[id].icon;
  open.setAttribute('aria-label', `Open ${stationMeta[id].label} panel`);
  open.title = `Open ${stationMeta[id].label} panel`;
  open.addEventListener('click', () => openStation(id));
  wrap.append(main, open);
  chips.append(wrap);
  chipEls.set(id, wrap);
}

/* ---------- HUD ---------- */
const hud = $('hud');
const hudToggle = $('hudToggle');
const setHudCollapsed = (c: boolean): void => {
  hud.classList.toggle('collapsed', c);
  hudToggle.setAttribute('aria-expanded', String(!c));
  $('hudCaret').textContent = c ? '+' : '-';
};
hudToggle.addEventListener('click', () => setHudCollapsed(!hud.classList.contains('collapsed')));
setHudCollapsed(window.innerWidth < 700);

const bindLayer = (id: string, key: keyof typeof renderer.layers): void => {
  const el = $<HTMLInputElement>(id);
  el.checked = renderer.layers[key];
  el.addEventListener('change', () => {
    renderer.layers[key] = el.checked;
  });
};
bindLayer('lyLidar', 'lidar');
bindLayer('lyGrid', 'grid');
bindLayer('lyPath', 'path');
bindLayer('lyFog', 'fog');

let toastTimer = 0;
sim.onMessage = (text) => {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 2600);
};

/* ---------- Plain view ---------- */
const plain = $('plain');
const app = $('app');
const plainToggle = $('plainToggle');
let plainOn = false;

function setPlain(on: boolean): void {
  plainOn = on;
  if (on) {
    closeDrawer();
    plain.innerHTML = renderPlain(stationOrder);
    $('plainBack').addEventListener('click', () => setPlain(false));
    $('plainPrint').addEventListener('click', () => window.print());
    window.scrollTo(0, 0);
  }
  plain.hidden = !on;
  app.hidden = on;
  document.body.classList.toggle('plain-on', on);
  plainToggle.setAttribute('aria-pressed', String(on));
  history.replaceState(null, '', on ? '#plain' : location.pathname + location.search);
  if (!on) renderer.resize();
}
plainToggle.addEventListener('click', () => setPlain(!plainOn));

/* Printing always yields the plain layout. */
window.addEventListener('beforeprint', () => {
  if (!plainOn) {
    plain.innerHTML = renderPlain(stationOrder);
    document.body.classList.add('printing');
  }
});
window.addEventListener('afterprint', () => document.body.classList.remove('printing'));

/* ---------- Keyboard ---------- */
const keyMap: Record<string, keyof Keys> = {
  w: 'forward', arrowup: 'forward',
  s: 'back', arrowdown: 'back',
  a: 'left', arrowleft: 'left',
  d: 'right', arrowright: 'right',
  ' ': 'brake',
};

function onKey(e: KeyboardEvent, down: boolean): void {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target as HTMLElement;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  if (down && e.key === 'Escape') {
    if (openId) closeDrawer();
    return;
  }
  if (plainOn) return;
  const k = e.key.toLowerCase();
  if (down && k === 'r') {
    sim.reset();
    e.preventDefault();
    return;
  }
  const action = keyMap[k];
  if (!action) return;
  e.preventDefault();
  sim.keys[action] = down;
}
window.addEventListener('keydown', (e) => onKey(e, true));
window.addEventListener('keyup', (e) => onKey(e, false));
window.addEventListener('blur', () => {
  sim.keys.forward = sim.keys.back = sim.keys.left = sim.keys.right = sim.keys.brake = false;
});

/* ---------- Main loop ---------- */
let last = performance.now();
let fps = 60;
let hudAcc = 0;

function frame(now: number): void {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  if (!plainOn) {
    sim.update(dt);
    renderer.update(dt);
    renderer.draw();
    if (dt > 0) fps += (1 / dt - fps) * 0.1;
    hudAcc += dt;
    if (hudAcc > 0.12) {
      hudAcc = 0;
      updateHud();
    }
  }
  requestAnimationFrame(frame);
}

function updateHud(): void {
  const v = sim.vehicle;
  const deg = (r: number): number => (r * 180) / Math.PI;
  $('hPos').textContent = `${v.x.toFixed(1)}, ${v.y.toFixed(1)} m`;
  $('hTheta').textContent = `${deg(v.theta).toFixed(0)} deg`;
  $('hVel').textContent = `${v.v.toFixed(2)} m/s`;
  $('hSteer').textContent = `${deg(v.delta).toFixed(1)} deg`;
  const mode = $('hMode');
  mode.textContent = sim.mode;
  mode.dataset.mode = sim.mode;
  $('hExplored').textContent = `${(sim.grid.exploredFraction() * 100).toFixed(0)}%`;
  $('hFps').textContent = fps.toFixed(0);

  for (const [id, el] of chipEls) {
    const docked = sim.mode === 'DOCKED' && sim.currentStation === id;
    const target = (sim.mode === 'PLANNING' || sim.mode === 'TRACKING') && sim.goalStation === id;
    el.classList.toggle('is-docked', docked);
    el.classList.toggle('is-target', target);
  }
}

if (location.hash === '#plain') setPlain(true);
requestAnimationFrame(frame);
