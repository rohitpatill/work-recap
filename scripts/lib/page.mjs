// Turns a checked report and its measured stats into the page's HTML.

import { fmtDuration } from './dates.mjs';

export const STATUSES = { done: 'Done', 'in-progress': 'In progress', explored: 'Explored', blocked: 'Blocked', dropped: 'Dropped' };
const BAR_MAX_PX = 56;

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/** Escaped text, with `backticks` shown as code. */
const rich = (text) => escapeHtml(text).replace(/`([^`]+)`/g, '<code>$1</code>');
const slug = (text, index) => `p${index + 1}-${String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}`;
const list = (items, className, render = rich) =>
  `<ul${className ? ` class="${className}"` : ''}>${items.map((item) => `<li>${render(item)}</li>`).join('')}</ul>`;

function section(title, items, className, render) {
  return items?.length ? `<h4>${title}</h4>${list(items, className, render)}` : '';
}

function topicHtml(topic) {
  const body = [
    section('What was done', topic.details),
    section('Still open', topic.open),
    section('Commits', topic.commits, 'commits'),
    section('Files', topic.files, 'files', escapeHtml),
    section('Source chats', topic.chats, 'chats', (chat) => `<code>${escapeHtml(chat.id)}</code>${rich(chat.title || '')}`),
  ].join('');
  return `<details class="topic">
<summary><span class="topic-head"><span class="topic-title">${rich(topic.title)}</span>
<span class="badge ${topic.status}">${STATUSES[topic.status]}</span>${topic.when ? `<span class="when">${escapeHtml(topic.when)}</span>` : ''}</span>
<span class="topic-summary">${rich(topic.summary)}</span></summary>
${body ? `<div class="topic-body">${body}</div>` : ''}
</details>`;
}

function projectHtml(project, index) {
  return `<section class="project" id="${slug(project.name, index)}">
<h2>${escapeHtml(project.name)}</h2>
${project.path ? `<p class="path">${escapeHtml(project.path)}</p>` : ''}
${project.summary ? `<p class="summary">${rich(project.summary)}</p>` : ''}
${project.topics.map(topicHtml).join('\n')}
</section>`;
}

function statsHtml(totals) {
  const tiles = [
    [totals.projects, totals.projects === 1 ? 'Project' : 'Projects'],
    [totals.chats, totals.chats === 1 ? 'Chat' : 'Chats'],
    [totals.prompts, 'Requests made'],
    [totals.activeDays, totals.activeDays === 1 ? 'Active day' : 'Active days'],
    [`~${fmtDuration(totals.activeMs)}`, 'Active time'],
    [totals.commits, totals.commits === 1 ? 'Commit' : 'Commits'],
  ];
  return `<ul class="stats">${tiles.map(([value, label]) => `<li><b>${escapeHtml(value)}</b><span>${label}</span></li>`).join('')}</ul>`;
}

function activityHtml(days) {
  if (days.length < 2) return '';
  const peak = Math.max(1, ...days.map((day) => day.prompts));
  const columns = days.map((day) => {
    const height = Math.round((day.prompts / peak) * BAR_MAX_PX);
    const label = `${day.weekday} ${day.date}: ${day.prompts} request${day.prompts === 1 ? '' : 's'}`;
    return `<div class="day${day.prompts ? '' : ' quiet'}" title="${label}" aria-label="${label}">
<div class="count">${day.prompts || ''}</div><div class="bar" style="height:${height}px"></div>
<span class="weekday">${day.weekday}</span>${Number(day.date.slice(8))}</div>`;
  });
  return `<section class="activity"><h2>Requests per day</h2><div class="days">${columns.join('')}</div></section>`;
}

function toolbarHtml(projects) {
  const chips = projects.map(
    (project, index) => `<a class="chip" href="#${slug(project.name, index)}">${escapeHtml(project.name)}<small>${project.topics.length}</small></a>`,
  );
  return `<div class="toolbar"><nav aria-label="Projects">${chips.join('')}</nav>
<button type="button" id="expand-all">Expand all</button><button type="button" id="collapse-all">Collapse all</button></div>`;
}

export function pageTitle(digest) {
  const { fromLabel, toLabel, from, to } = digest.range;
  const day = (label) => label.replace(/ \d\d:\d\d$/, '').replace(/^\w+ /, '');
  if (from === to) return `Work recap: ${day(fromLabel)}`;
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `Work recap: ${sameYear ? day(fromLabel).replace(/ \d{4}$/, '') : day(fromLabel)} to ${day(toLabel)}`;
}

export function renderPage(template, report, digest, generatedLabel) {
  const title = pageTitle(digest);
  const scope = report.project ? ` Limited to projects matching "${escapeHtml(report.project)}".` : '';
  const content = `<header>
<p class="eyebrow">Work recap</p>
<h1>${escapeHtml(title.replace('Work recap: ', ''))}</h1>
${report.headline ? `<p class="headline">${rich(report.headline)}</p>` : ''}
${statsHtml(digest.totals)}
${activityHtml(digest.days)}
</header>
${toolbarHtml(report.projects)}
${report.projects.map(projectHtml).join('\n')}
<footer>
<p>Built from the Claude Code chats on this machine. Numbers are counted from the transcripts and from git; the summaries are written by Claude and can miss context.${scope}</p>
<p>Times are local (${escapeHtml(digest.range.timezone)}). Active time counts gaps under five minutes between messages, so it is an estimate. Generated ${escapeHtml(generatedLabel)}.</p>
</footer>`;
  return template.replace('{{TITLE}}', () => escapeHtml(title)).replace('{{CONTENT}}', () => content);
}
