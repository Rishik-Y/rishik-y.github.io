import './style.css';
import { resume, stationOrder } from './data/resume';
import type { StationId } from './data/resume';
import { WorldRenderer } from './render';
import type { WorldMilestone, WorldZone } from './render';
import { renderPlain, renderPortfolio, sectionTitle } from './ui/sections';
import type { ExpZone } from './ui/sections';

const $opt = <T extends HTMLElement>(id: string): T | null =>
  document.getElementById(id) as T | null;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

document.title = `${resume.name} · Portfolio`;
const brandName = $opt('brandName');
if (brandName) brandName.textContent = resume.name;
const brandTitle = $opt('brandTitle');
if (brandTitle) brandTitle.textContent = 'Autonomy · Teaching · Networks · Systems';

const content = $('content');
content.innerHTML = renderPortfolio(stationOrder);

/* ---------- Top Navigation ---------- */
const navLinks = $('navLinks');
const navMap = new Map<StationId, HTMLAnchorElement>();
let autoScrollUntil = 0;

for (const id of stationOrder) {
  const a = document.createElement('a');
  a.className = 'nav-link';
  a.href = `#sec-${id}`;
  a.dataset.station = id;
  a.textContent = sectionTitle(id);
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const target = document.getElementById(`sec-${id}`);
    if (!target) return;
    autoScrollUntil = performance.now() + 750;
    const top = Math.max(0, target.offsetTop - 72);
    window.scrollTo({ top, behavior: 'smooth' });
  });
  navLinks.append(a);
  navMap.set(id, a);
}

/* ---------- Full-Viewport Scroll-Driven World ---------- */
const canvas =
  $opt<HTMLCanvasElement>('worldCanvas') ??
  $opt<HTMLCanvasElement>('trackCanvas') ??
  document.querySelector<HTMLCanvasElement>('canvas');
if (!canvas) throw new Error('Missing world canvas element');

const world = new WorldRenderer(canvas);
const expCards = Array.from(content.querySelectorAll<HTMLElement>('.exp-card'));

function maxScrollY(): number {
  return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
}

function computeMilestones(): void {
  const maxY = maxScrollY();
  const list: WorldMilestone[] = stationOrder.map((id) => {
    if (id === 'overview') return { id, label: sectionTitle(id), progress: 0 };
    if (id === 'contact') return { id, label: sectionTitle(id), progress: 1 };
    const el = document.getElementById(`sec-${id}`);
    const raw = el ? (el.offsetTop - 88) / maxY : 0;
    return {
      id,
      label: sectionTitle(id),
      progress: Math.min(0.95, Math.max(0.05, raw)),
    };
  });
  world.setMilestones(list);
}

/* ---------- Sudden Wayland Stride-Shear Glitch (GSoC) ---------- */
let glitchTimer = 0;
let gsocGlitchedOnce = false;

function fireWaylandGlitch(): void {
  world.triggerGlitch(1);
  document.body.classList.remove('wayland-glitch');
  void document.body.offsetWidth;
  document.body.classList.add('wayland-glitch');
  window.clearTimeout(glitchTimer);
  glitchTimer = window.setTimeout(() => {
    document.body.classList.remove('wayland-glitch');
  }, 460);
}

for (const btn of Array.from(content.querySelectorAll<HTMLButtonElement>('[data-replay-glitch]'))) {
  btn.addEventListener('click', () => fireWaylandGlitch());
}

/* ---------- Active Section & Theme Zone Detection ---------- */
let activeId: StationId = 'overview';
let activeZone: WorldZone = 'overview';

function detectActiveStation(): StationId {
  const scrollY = window.scrollY;
  if (scrollY + window.innerHeight >= document.documentElement.scrollHeight - 28) {
    return 'contact';
  }
  const probe = scrollY + Math.min(260, window.innerHeight * 0.36);
  let current: StationId = 'overview';
  for (const id of stationOrder) {
    const el = document.getElementById(`sec-${id}`);
    if (el && el.offsetTop <= probe) current = id;
  }
  return current;
}

function detectActiveZone(station: StationId): { zone: WorldZone; activeCard: HTMLElement | null } {
  if (station === 'overview') return { zone: 'overview', activeCard: null };
  if (station === 'experience' && expCards.length > 0) {
    const probeY = window.scrollY + window.innerHeight * 0.42;
    let best = expCards[0];
    let bestDist = Infinity;
    for (const c of expCards) {
      const rect = c.getBoundingClientRect();
      const mid = rect.top + window.scrollY + rect.height * 0.4;
      const d = Math.abs(mid - probeY);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    const z = (best.dataset.expZone as ExpZone | undefined) ?? 'autonomy';
    return { zone: z, activeCard: best };
  }
  return { zone: 'outro', activeCard: null };
}

const ZONE_LABELS: Record<WorldZone, string> = {
  overview: 'OVERVIEW',
  autonomy: 'AUTONOMY',
  teaching: 'TEACHING',
  network: 'NETWORKS',
  systems: 'SYSTEMS',
  outro: 'PORTFOLIO',
};

function syncUI(): void {
  const id = detectActiveStation();
  if (id !== activeId || !navMap.get(id)?.classList.contains('active')) {
    activeId = id;
    for (const [k, el] of navMap) el.classList.toggle('active', k === id);
    world.setActiveStation(id);
  }

  const { zone, activeCard } = detectActiveZone(id);
  for (const c of expCards) {
    c.classList.toggle('is-active', c === activeCard);
  }

  if (zone !== activeZone) {
    activeZone = zone;
    world.setZone(zone);
    document.body.dataset.zone = zone;
    if (zone === 'systems' && !gsocGlitchedOnce) {
      gsocGlitchedOnce = true;
      fireWaylandGlitch();
    }
  }
}

new ResizeObserver(() => computeMilestones()).observe(content);
window.addEventListener('resize', () => computeMilestones());
computeMilestones();
syncUI();

/* ---------- Plain / Print View ---------- */
const plain = $('plain');
const app = $('app');
const plainToggle = $('plainToggle');
let plainOn = false;

function setPlain(on: boolean): void {
  plainOn = on;
  if (on) {
    plain.innerHTML = renderPlain(stationOrder);
    $opt('plainBack')?.addEventListener('click', () => setPlain(false));
    $opt('plainPrint')?.addEventListener('click', () => window.print());
    window.scrollTo(0, 0);
  }
  plain.hidden = !on;
  app.hidden = on;
  plainToggle.setAttribute('aria-pressed', String(on));
  history.replaceState(null, '', on ? '#plain' : location.pathname + location.search);
  if (!on) {
    computeMilestones();
    world.resize();
  }
}
plainToggle.addEventListener('click', () => setPlain(!plainOn));

window.addEventListener('beforeprint', () => {
  if (!plainOn) plain.innerHTML = renderPlain(stationOrder);
});

/* ---------- Animation Loop ---------- */
let last = performance.now();
let hudAcc = 0;

function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;

  if (!plainOn) {
    const progress = window.scrollY / maxScrollY();
    world.setTargetProgress(progress, now < autoScrollUntil);
    const tele = world.update(dt);
    world.draw();

    hudAcc += dt;
    if (hudAcc >= 0.08) {
      hudAcc = 0;
      syncUI();
      const tZone = $opt('tZone');
      if (tZone) tZone.textContent = ZONE_LABELS[tele.zone];
      const tDist = $opt('tDist');
      if (tDist) tDist.textContent = `${tele.distM.toFixed(1)} m`;
      const tVel = $opt('tVel');
      if (tVel) tVel.textContent = `${tele.velocityMs >= 0 ? '+' : ''}${tele.velocityMs.toFixed(1)} m/s`;
      const tPitch = $opt('tPitch');
      if (tPitch) tPitch.textContent = `${tele.pitchDeg >= 0 ? '+' : ''}${tele.pitchDeg.toFixed(1)}°`;
      const tMode = $opt('tMode');
      if (tMode) {
        tMode.textContent = tele.mode;
        tMode.dataset.mode = tele.mode;
      }
    }
  }
  requestAnimationFrame(frame);
}

if (location.hash === '#plain') setPlain(true);
requestAnimationFrame(frame);
