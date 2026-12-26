import './style.css';
import { resume, stationOrder } from './data/resume';
import type { StationId } from './data/resume';
import { COCKPIT_META, CockpitRenderer, TrackRenderer } from './render';
import type { CockpitScene, TrackMilestone } from './render';
import { renderPlain, renderPortfolio, sectionTitle } from './ui/sections';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
};

document.title = `${resume.name} · Portfolio`;
$('brandName').textContent = resume.name;
$('brandTitle').textContent = 'Autonomy · Networks · Linux';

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
    manualScene = null;
    autoScrollUntil = performance.now() + 750;
    const top = Math.max(0, target.offsetTop - 72);
    window.scrollTo({ top, behavior: 'smooth' });
  });
  navLinks.append(a);
  navMap.set(id, a);
}

/* ---------- Live Systems Cockpit ---------- */
const cockpitCanvas = $<HTMLCanvasElement>('cockpitCanvas');
const cockpit = new CockpitRenderer(cockpitCanvas);
const cockpitTabs = Array.from($('cockpitTabs').querySelectorAll<HTMLButtonElement>('.ctab'));
const expCards = Array.from(content.querySelectorAll<HTMLElement>('.exp-card'));

let manualScene: CockpitScene | null = null;
let hoverScene: { scene: CockpitScene; focus: string } | null = null;

function applyCockpitScene(scene: CockpitScene, focus = ''): void {
  const meta = COCKPIT_META[scene];
  cockpit.setScene(scene, focus);
  $('cockpitBadge').textContent = meta.badge;
  $('cockpitTitle').textContent = meta.title;
  $('cockpitSub').textContent = focus ? `Focused: ${focus}` : meta.sub;
  $('cockpitMetric').textContent = meta.metric;
  for (const btn of cockpitTabs) {
    btn.classList.toggle('active', btn.dataset.scene === scene);
  }
}

for (const btn of cockpitTabs) {
  btn.addEventListener('click', () => {
    const s = btn.dataset.scene as CockpitScene | undefined;
    if (!s) return;
    manualScene = s;
    applyCockpitScene(s);
  });
}

// Clear manual cockpit override once user scrolls
window.addEventListener(
  'scroll',
  () => {
    if (manualScene && performance.now() > autoScrollUntil) manualScene = null;
  },
  { passive: true },
);

// Hovering any Experience, Project, or Skill card immediately previews its live system
for (const card of expCards) {
  const s = (card.dataset.scene as CockpitScene | undefined) ?? 'autonomy';
  const org = card.dataset.org ?? '';
  card.addEventListener('pointerenter', () => {
    hoverScene = { scene: s, focus: org };
    applyCockpitScene(s, org);
  });
  card.addEventListener('pointerleave', () => {
    hoverScene = null;
  });
}

for (const card of Array.from(content.querySelectorAll<HTMLElement>('.proj-card'))) {
  const domain = card.dataset.domain ?? '';
  card.addEventListener('pointerenter', () => {
    hoverScene = { scene: 'projects', focus: domain };
    applyCockpitScene('projects', domain);
  });
  card.addEventListener('pointerleave', () => {
    hoverScene = null;
  });
}

for (const card of Array.from(content.querySelectorAll<HTMLElement>('.skill-card'))) {
  const grp = card.dataset.skillGroup ?? '';
  card.addEventListener('pointerenter', () => {
    hoverScene = { scene: 'skills', focus: grp };
    applyCockpitScene('skills', grp);
  });
  card.addEventListener('pointerleave', () => {
    hoverScene = null;
  });
}

function sceneForScroll(active: StationId): { scene: CockpitScene; activeCard: HTMLElement | null } {
  if (active === 'experience' && expCards.length > 0) {
    const probeY = window.scrollY + Math.min(280, window.innerHeight * 0.36);
    let best = expCards[0];
    let bestDist = Infinity;
    for (const c of expCards) {
      const rect = c.getBoundingClientRect();
      const mid = rect.top + window.scrollY + rect.height * 0.35;
      const d = Math.abs(mid - probeY);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    const sc = (best.dataset.scene as CockpitScene | undefined) ?? 'autonomy';
    return { scene: sc, activeCard: best };
  }
  switch (active) {
    case 'overview':
      return { scene: 'overview', activeCard: null };
    case 'projects':
      return { scene: 'projects', activeCard: null };
    case 'research':
      return { scene: 'research', activeCard: null };
    case 'skills':
      return { scene: 'skills', activeCard: null };
    case 'education':
    case 'contact':
      return { scene: 'uplink', activeCard: null };
    default:
      return { scene: 'overview', activeCard: null };
  }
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
  manualScene = null;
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

function syncUI(): void {
  const id = detectActiveStation();
  if (id !== activeId || !navMap.get(id)?.classList.contains('active')) {
    activeId = id;
    for (const [k, el] of navMap) el.classList.toggle('active', k === id);
    track.setActiveStation(id);
  }

  const { scene, activeCard } = sceneForScroll(id);
  for (const c of expCards) {
    c.classList.toggle('is-live', c === activeCard);
  }

  if (manualScene) {
    applyCockpitScene(manualScene);
  } else if (hoverScene) {
    applyCockpitScene(hoverScene.scene, hoverScene.focus);
  } else {
    applyCockpitScene(scene, activeCard?.dataset.org ?? '');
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
    cockpit.resize();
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
    if (!trackDock.classList.contains('collapsed')) track.draw();

    cockpit.update(dt);
    cockpit.draw();

    hudAcc += dt;
    if (hudAcc >= 0.08) {
      hudAcc = 0;
      syncUI();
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
