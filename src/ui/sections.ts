import { resume, stationMeta } from '../data/resume';
import type { Link, StationId } from '../data/resume';

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function link(l: Link): string {
  const external = /^https?:/.test(l.href);
  const attrs = external ? ' target="_blank" rel="noopener noreferrer"' : '';
  return `<a href="${esc(l.href)}"${attrs}>${esc(l.label)}</a>`;
}

const tag = (s?: string): string => (s ? `<span class="tag">${esc(s)}</span>` : '');

function experience(): string {
  return resume.experience
    .map((e) => {
      const bullets = e.bullets
        .map((b) => {
          const head = b.title
            ? `<div class="sub"><strong>${esc(b.title)}</strong>${tag(b.domain)}${b.stack ? `<span class="stack">${esc(b.stack)}</span>` : ''}</div>`
            : '';
          return `<li>${head}<p>${esc(b.text)}</p></li>`;
        })
        .join('');
      const links = e.links ? `<p class="links">${e.links.map(link).join(' \u00b7 ')}</p>` : '';
      return `<article class="item">
        <header><h3>${esc(e.org)}</h3><span class="dates">${esc(e.start)} \u2013 ${esc(e.end)}</span></header>
        <div class="meta">${esc(e.role)} \u00b7 ${esc(e.location)}</div>
        <div class="meta2">${tag(e.domain)}${e.stack ? `<span class="stack">${esc(e.stack)}</span>` : ''}</div>
        <ul>${bullets}</ul>${links}
      </article>`;
    })
    .join('');
}

function projects(): string {
  return resume.projects
    .map(
      (p) => `<article class="item">
        <header><h3>${esc(p.name)}</h3>${tag(p.domain)}</header>
        <div class="meta2"><span class="stack">${esc(p.stack)}</span></div>
        <p>${esc(p.text)}</p>
      </article>`,
    )
    .join('');
}

function research(): string {
  const pubs = resume.publications
    .map(
      (p) => `<article class="item">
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
        `<li><div class="sub"><strong>${esc(b.title ?? '')}</strong>${tag(b.domain)}</div><p>${esc(b.text)}</p></li>`,
    )
    .join('');
  return `<h4>Publications</h4>${pubs}
    <h4>Research work</h4>
    <p class="meta">${esc(resume.researchAffiliation)}</p>
    <ul>${work}</ul>`;
}

function skills(): string {
  const groups = resume.skills
    .map(
      (g) =>
        `<div class="skill"><h4>${esc(g.group)}</h4><div class="chips">${g.items.map((i) => `<span class="tag">${esc(i)}</span>`).join('')}</div></div>`,
    )
    .join('');
  return `${groups}<p class="note">${esc(resume.skillsNote)}</p>`;
}

function education(): string {
  const e = resume.education;
  return `<article class="item">
      <header><h3>${esc(e.school)}</h3><span class="dates">${esc(e.years)}</span></header>
      <div class="meta">${esc(e.degree)} \u00b7 ${esc(e.location)}</div>
    </article>
    <h4>${esc(e.responsibility.title)}</h4>
    <article class="item">
      <header><h3>${esc(e.responsibility.role)}</h3><span class="dates">${esc(e.responsibility.dates)}</span></header>
      <p>${esc(e.responsibility.text)}</p>
    </article>
    <h4>Achievements</h4>
    <ul>${e.achievements.map((a) => `<li><p>${esc(a)}</p></li>`).join('')}</ul>`;
}

function contact(): string {
  return `<ul class="contact">
      <li><span>Email</span><a href="mailto:${esc(resume.email)}">${esc(resume.email)}</a></li>
      <li><span>LinkedIn</span>${link(resume.linkedin)}</li>
      <li><span>GitHub</span>${link(resume.github)}</li>
      <li><span>R\u00e9sum\u00e9</span><a href="${esc(resume.pdfHref)}" download>Download PDF</a></li>
    </ul>`;
}

function overview(): string {
  return `<h3 class="big">${esc(resume.name)}</h3>
    <p class="meta">${esc(resume.title)}</p>
    <ul>${resume.highlights.map((h) => `<li><p>${esc(h)}</p></li>`).join('')}</ul>
    <p class="links">${link(resume.github)} \u00b7 ${link(resume.linkedin)} \u00b7 <a href="mailto:${esc(resume.email)}">${esc(resume.email)}</a></p>
    <p class="links">${resume.archiveLinks.map(link).join(' \u00b7 ')}</p>
    <p class="note">Tip: click anywhere on the map or a station chip to send the vehicle. Use W A S D / arrows to take manual control.</p>`;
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
      <p class="links no-print"><button type="button" id="plainBack" class="btn primary">Back to Map</button>
        <button type="button" id="plainPrint" class="btn">Print</button>
        <a class="btn" href="${esc(resume.pdfHref)}" download>Download PDF</a>
        ${resume.archiveLinks.map(link).join(' ')}</p>
    </header>
    ${body}
  </div>`;
}
