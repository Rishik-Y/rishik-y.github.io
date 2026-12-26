import { resume, stationMeta } from '../data/resume';
import type { ExperienceItem, Link, StationId } from '../data/resume';

export type ExpZone = 'autonomy' | 'teaching' | 'network' | 'systems';

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function link(l: Link, cls = '', labelOverride?: string): string {
  const external = /^https?:/.test(l.href);
  const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
  const classAttr = cls ? ` class="${cls}"` : '';
  return `<a href="${esc(l.href)}"${classAttr}${attrs}>${esc(labelOverride ?? l.label)}</a>`;
}

const tag = (s?: string): string => (s ? `<span class="tag">${esc(s)}</span>` : '');

function classifyExperience(e: ExperienceItem): { zone: ExpZone; kicker: string } {
  const hay = `${e.org} ${e.role} ${e.domain ?? ''} ${e.stack ?? ''}`.toLowerCase();
  if (hay.includes('sonic') || hay.includes('network')) {
    return { zone: 'network', kicker: 'CHAPTER // NETWORKS & TRAFFIC VISIBILITY' };
  }
  if (hay.includes('teaching') || hay.includes('academic')) {
    return { zone: 'teaching', kicker: 'CHAPTER // TEACHING & SYSTEMS MENTORSHIP' };
  }
  if (hay.includes('waycrate') || hay.includes('wayland') || hay.includes('summer of code')) {
    return { zone: 'systems', kicker: 'CHAPTER // LINUX SYSTEMS & WAYLAND CAPTURE' };
  }
  return { zone: 'autonomy', kicker: 'CHAPTER // AUTONOMOUS SYSTEMS & 3D SLAM' };
}

function overview(): string {
  const highlights = resume.highlights
    .map(
      (h) =>
        `<div class="highlight-card"><span class="highlight-bullet">&rsaquo;</span><span>${esc(h)}</span></div>`,
    )
    .join('');

  return `<div class="hero-eyebrow"><span class="hero-dot"></span>Autonomous Systems &middot; Networks &middot; Linux Systems</div>
    <h1>${esc(resume.name)}</h1>
    <p class="hero-sub">${esc(resume.title)}</p>
    <div class="hero-cta">
      <a class="btn primary" href="${esc(resume.pdfHref)}" download>Download R&eacute;sum&eacute; PDF</a>
      ${link(resume.github, 'btn', 'GitHub')}
      ${link(resume.linkedin, 'btn', 'LinkedIn')}
      <a class="btn" href="mailto:${esc(resume.email)}">Email</a>
      ${resume.archiveLinks.map((l) => link(l, 'btn subtle', 'GSoC Archive \u2197')).join('')}
    </div>
    <div class="highlights-grid">${highlights}</div>
    <div class="scroll-cue" id="scrollCue">&darr; Scroll to drive through Autonomy, Teaching, Networks &amp; Systems</div>`;
}

function experience(): string {
  const items = resume.experience
    .map((e) => {
      const { zone, kicker } = classifyExperience(e);
      const bullets = e.bullets
        .map((b) => {
          const head = b.title
            ? `<div class="sub"><strong>${esc(b.title)}</strong>${tag(b.domain)}${b.stack ? `<span class="stack">${esc(b.stack)}</span>` : ''}</div>`
            : '';
          return `<li>${head}<p>${esc(b.text)}</p></li>`;
        })
        .join('');
      const metaRow =
        e.domain || e.stack
          ? `<div class="meta2">${tag(e.domain)}${e.stack ? `<span class="stack">${esc(e.stack)}</span>` : ''}</div>`
          : '';
      const linksHtml = e.links ? e.links.map((l) => link(l)).join(' \u00b7 ') : '';
      const glitchBtn =
        zone === 'systems'
          ? '<button type="button" class="glitch-replay" data-replay-glitch>Replay Wayland glitch &#8635;</button>'
          : '';
      const footer =
        linksHtml || glitchBtn ? `<div class="links">${linksHtml}${glitchBtn}</div>` : '';

      return `<article class="item exp-card" data-exp-zone="${zone}">
        <div class="exp-kicker">${kicker}</div>
        <header><h3>${esc(e.org)}</h3><span class="dates">${esc(e.start)} \u2013 ${esc(e.end)}</span></header>
        <div class="meta">${esc(e.role)} \u00b7 ${esc(e.location)}</div>
        ${metaRow}
        <ul>${bullets}</ul>${footer}
      </article>`;
    })
    .join('');
  return `<div class="exp-stream">${items}</div>`;
}

function projects(): string {
  const cards = resume.projects
    .map(
      (p) => `<article class="item">
        <header><h3>${esc(p.name)}</h3>${tag(p.domain)}</header>
        <div class="meta2"><span class="stack">${esc(p.stack)}</span></div>
        <p>${esc(p.text)}</p>
      </article>`,
    )
    .join('');
  return `<div class="projects-grid">${cards}</div>`;
}

function research(): string {
  const pubs = resume.publications
    .map(
      (p) => `<article class="item research-featured">
        <header><h3>${esc(p.title)}</h3><span class="badge">${esc(p.status)}</span></header>
        <div class="meta">${esc(p.venue)}</div>
        <div class="meta2"><span class="stack">${esc(p.stack)}</span></div>
        <p>${esc(p.text)}</p>
      </article>`,
    )
    .join('');
  const lab = resume.experience[0];
  const work = lab.bullets
    .map(
      (b) =>
        `<li><div class="sub"><strong>${esc(b.title ?? '')}</strong>${tag(b.domain)}${b.stack ? `<span class="stack">${esc(b.stack)}</span>` : ''}</div><p>${esc(b.text)}</p></li>`,
    )
    .join('');
  return `${pubs}
    <h3 class="subhead">Active Research &amp; Lab Work</h3>
    <article class="item">
      <div class="meta">${esc(resume.researchAffiliation)}</div>
      <ul>${work}</ul>
    </article>`;
}

function skills(): string {
  const groups = resume.skills
    .map(
      (g) =>
        `<div class="skill-card"><h4>${esc(g.group)}</h4><div class="chips">${g.items.map((i) => `<span class="tag">${esc(i)}</span>`).join('')}</div></div>`,
    )
    .join('');
  return `<div class="skills-grid">${groups}</div><p class="note">${esc(resume.skillsNote)}</p>`;
}

function education(): string {
  const e = resume.education;
  return `<div class="edu-grid">
      <article class="item">
        <header><h3>${esc(e.school)}</h3><span class="dates">${esc(e.years)}</span></header>
        <div class="meta">${esc(e.degree)} \u00b7 ${esc(e.location)}</div>
      </article>
      <article class="item">
        <header><h3>${esc(e.responsibility.role)}</h3><span class="dates">${esc(e.responsibility.dates)}</span></header>
        <div class="meta">${esc(e.responsibility.title)}</div>
        <p>${esc(e.responsibility.text)}</p>
      </article>
      <article class="item">
        <header><h3>Achievements</h3></header>
        <ul class="ach-list">${e.achievements.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>
      </article>
    </div>`;
}

function contact(): string {
  return `<div class="contact-grid">
      <a class="contact-card" href="mailto:${esc(resume.email)}">
        <span class="contact-label">Email</span>
        <span class="contact-val">${esc(resume.email)}</span>
      </a>
      <a class="contact-card" href="${esc(resume.github.href)}" target="_blank" rel="noopener noreferrer">
        <span class="contact-label">GitHub</span>
        <span class="contact-val">${esc(resume.github.label)}</span>
      </a>
      <a class="contact-card" href="${esc(resume.linkedin.href)}" target="_blank" rel="noopener noreferrer">
        <span class="contact-label">LinkedIn</span>
        <span class="contact-val">${esc(resume.linkedin.label)}</span>
      </a>
      <a class="contact-card" href="${esc(resume.pdfHref)}" download>
        <span class="contact-label">R&eacute;sum&eacute;</span>
        <span class="contact-val">Download PDF &darr;</span>
      </a>
    </div>`;
}

export function renderSection(id: StationId): string {
  switch (id) {
    case 'overview':
      return overview();
    case 'experience':
      return experience();
    case 'projects':
      return projects();
    case 'research':
      return research();
    case 'skills':
      return skills();
    case 'education':
      return education();
    case 'contact':
      return contact();
  }
}

export function sectionTitle(id: StationId): string {
  return stationMeta[id].label;
}

export function renderPortfolio(order: StationId[]): string {
  return order
    .map((id, idx) => {
      if (id === 'overview') {
        return `<section id="sec-overview" class="chapter chapter-overview" data-station="overview">${overview()}</section>`;
      }
      return `<section id="sec-${id}" class="chapter chapter-${id}" data-station="${id}">
        <div class="section-head">
          <span class="section-num">${String(idx).padStart(2, '0')}</span>
          <h2>${esc(sectionTitle(id))}</h2>
        </div>
        ${renderSection(id)}
      </section>`;
    })
    .join('');
}

export function renderPlain(order: StationId[]): string {
  const body = order
    .filter((id) => id !== 'overview')
    .map((id) => `<section class="p-sec"><h2>${esc(sectionTitle(id))}</h2>${renderSection(id)}</section>`)
    .join('');
  return `<div class="plain-wrap">
    <header class="p-head">
      <h1>${esc(resume.name)}</h1>
      <p class="meta">${esc(resume.title)}</p>
      <p class="links">${link(resume.github)} \u00b7 ${link(resume.linkedin)} \u00b7 <a href="mailto:${esc(resume.email)}">${esc(resume.email)}</a></p>
      <p class="links no-print">
        <button type="button" id="plainBack" class="btn primary">Back to Portfolio</button>
        <button type="button" id="plainPrint" class="btn">Print</button>
        <a class="btn" href="${esc(resume.pdfHref)}" download>Download PDF</a>
        ${resume.archiveLinks.map((l) => link(l)).join(' ')}
      </p>
    </header>
    ${body}
  </div>`;
}
