import './style.css';
import { resume, stationOrder } from './data/resume';
import type { StationId } from './data/resume';
import { TrackRenderer } from './render';
import type { TrackMilestone } from './render';
import { renderPlain, renderPortfolio, sectionTitle } from './ui/sections';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

document.title = `${resume.name} · Portfolio`;
$('brandName').textContent = resume.name;
$('brandTitle').textContent = resume.shortTitle;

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

/* ---------- Scroll-Driven Autonomous Track ---------- */
const trackCanvas = $<HTMLCanvasElement>('trackCanvas');
const track = new TrackRenderer(trackCanvas);
const trackDock = $('trackDock');
const trackToggle = $('trackToggle');

const setTrackCollapsed = (collapsed: boolean): void => {
  trackDock.classList.toggle('collapsed', collapsed);
  document.body.classList.toggle('track-collapsed', collapsed);
  trackToggle.setAttribute('aria-expanded', String(!collapsed));
  trackToggle.textContent = collapsed ? 'Show Track' : 'Minimize';
  if (!collapsed) window.setTimeout(() => track.resize(), 240);
};
trackToggle.addEventListener('click', () => setTrackCollapsed(!trackDock.classList.contains('collapsed')));

function maxScrollY(): number {
  return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
}

function computeMilestones(): void {
  const maxY = maxScrollY();
  const list: TrackMilestone[] = stationOrder.map((id) => {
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
  track.setMilestones(list);
}

track.onSeek = (progress, smooth) => {
  if (smooth) autoScrollUntil = performance.now() + 650;
  window.scrollTo({
    top: progress * maxScrollY(),
    behavior: smooth ? 'smooth' : 'auto',
  });
};

let activeId: StationId = 'overview';

function detectActiveStation(): StationId {
  const scrollY = window.scrollY;
  if (scrollY + window.innerHeight >= document.documentElement.scrollHeight - 28) {
    return 'contact';
  }
  const probe = scrollY + Math.min(240, window.innerHeight * 0.34);
  let current: StationId = 'overview';
  for (const id of stationOrder) {
    const el = document.getElementById(`sec-${id}`);
    if (el && el.offsetTop <= probe) current = id;
  }
  return current;
}

function syncNavHighlight(id: StationId): void {
  if (id === activeId && navMap.get(id)?.classList.contains('active')) return;
  activeId = id;
  for (const [k, el] of navMap) {
    el.classList.toggle('active', k === id);
  }
  track.setActiveStation(id);
}

new ResizeObserver(() => computeMilestones()).observe(content);
window.addEventListener('resize', () => computeMilestones());
computeMilestones();
syncNavHighlight(detectActiveStation());

/* ---------- Plain / Print View ---------- */
const plain = $('plain');
const app = $('app');
const plainToggle = $('plainToggle');
let plainOn = false;

function setPlain(on: boolean): void {
  plainOn = on;
  if (on) {
    plain.innerHTML = renderPlain(stationOrder);
    $('plainBack').addEventListener('click', () => setPlain(false));
    $('plainPrint').addEventListener('click', () => window.print());
    window.scrollTo(0, 0);
  }
  plain.hidden = !on;
  app.hidden = on;
  plainToggle.setAttribute('aria-pressed', String(on));
  history.replaceState(null, '', on ? '#plain' : location.pathname + location.search);
  if (!on) {
    computeMilestones();
    track.resize();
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
    track.setTargetProgress(progress, now < autoScrollUntil);
    const tele = track.update(dt);
    if (!trackDock.classList.contains('collapsed')) {
      track.draw();
    }

    hudAcc += dt;
    if (hudAcc >= 0.08) {
      hudAcc = 0;
      syncNavHighlight(detectActiveStation());
      $('tDist').textContent = `${tele.distM.toFixed(1)} m`;
      $('tVel').textContent = `${tele.velocityMs >= 0 ? '+' : ''}${tele.velocityMs.toFixed(1)} m/s`;
      $('tPitch').textContent = `${tele.pitchDeg >= 0 ? '+' : ''}${tele.pitchDeg.toFixed(1)}°`;
      const modeEl = $('tMode');
      modeEl.textContent = tele.mode;
      modeEl.dataset.mode = tele.mode;
    }
  }
  requestAnimationFrame(frame);
}

if (location.hash === '#plain') setPlain(true);
requestAnimationFrame(frame);
