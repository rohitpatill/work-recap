#!/usr/bin/env node
// Builds the HTML recap page from a report Claude wrote. Claude supplies the
// judgement (topics, summaries); this script supplies the numbers, measured
// again from the transcripts, so the page header can never drift from them.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { collect } from './lib/collect.mjs';
import { fmtDuration, fmtStamp, resolveRange } from './lib/dates.mjs';
import { buildDigest } from './lib/digest.mjs';
import { renderPage, STATUSES } from './lib/page.mjs';
import { projectsRoot } from './lib/transcripts.mjs';

const TEMPLATE = fileURLToPath(new URL('../assets/template.html', import.meta.url));

const HELP = `Usage: node render.mjs --report <report.json> [options]

  --report <file>   The report JSON (see references/report-format.md).
  --out <file>      Where to write the page. Default: work-recap-<from>-to-<to>.html
                    in the current folder.
  --cleanup         Delete the report JSON after the page is written.
  --root <dir>      Transcript folder. Default: ~/.claude/projects.`;

function parseArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const name = argv[i].replace(/^--/, '');
    if (name === 'cleanup' || name === 'help') options[name] = true;
    else if (['report', 'out', 'root'].includes(name) && argv[i + 1] !== undefined) options[name] = argv[(i += 1)];
    else throw new Error(`Unknown or incomplete option "${argv[i]}".`);
  }
  return options;
}

const isText = (value) => typeof value === 'string' && value.trim() !== '';
const isTextList = (value) => value === undefined || (Array.isArray(value) && value.every(isText));

function checkTopic(topic, where, problems) {
  if (!topic || typeof topic !== 'object') return problems.push(`${where} must be an object.`);
  if (!isText(topic.title)) problems.push(`${where}.title must be text.`);
  if (!isText(topic.summary)) problems.push(`${where}.summary must be text.`);
  if (!Object.hasOwn(STATUSES, topic.status)) problems.push(`${where}.status must be one of: ${Object.keys(STATUSES).join(', ')}.`);
  if (topic.when !== undefined && !isText(topic.when)) problems.push(`${where}.when must be text.`);
  for (const key of ['details', 'open', 'commits', 'files']) {
    if (!isTextList(topic[key])) problems.push(`${where}.${key} must be a list of text.`);
  }
  const chats = topic.chats ?? [];
  if (!Array.isArray(chats) || !chats.every((chat) => chat && isText(chat.id))) problems.push(`${where}.chats must be a list of { id, title }.`);
  return problems;
}

/** Every problem in the report, so one run is enough to fix them all. */
function checkReport(report) {
  const problems = [];
  if (!report || typeof report !== 'object' || Array.isArray(report)) return ['The report must be a JSON object.'];
  if (!isText(report.from)) problems.push('from must be the start date of the range, as YYYY-MM-DD.');
  if (report.to !== undefined && !isText(report.to)) problems.push('to must be text when present.');
  if (report.headline !== undefined && !isText(report.headline)) problems.push('headline must be text.');
  if (!Array.isArray(report.projects) || report.projects.length === 0) return [...problems, 'projects must be a list with at least one project.'];
  report.projects.forEach((project, p) => {
    const where = `projects[${p}]`;
    if (!project || !isText(project.name)) problems.push(`${where}.name must be text.`);
    if (!Array.isArray(project?.topics) || project.topics.length === 0) problems.push(`${where}.topics must be a list with at least one topic.`);
    else project.topics.forEach((topic, t) => checkTopic(topic, `${where}.topics[${t}]`, problems));
  });
  return problems;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.report) {
    console.log(HELP);
    if (!options.help) process.exitCode = 2;
    return;
  }
  let report;
  try {
    report = JSON.parse(fs.readFileSync(options.report, 'utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new Error(`Cannot read the report at ${options.report}: ${error.message}`);
  }
  const problems = checkReport(report);
  if (problems.length) throw new Error(`The report needs fixing:\n  - ${problems.join('\n  - ')}`);

  const range = resolveRange(report.from, report.to);
  const root = projectsRoot(options.root);
  const digest = buildDigest(collect(root, range), range, { root, project: report.project, budget: 2000 });
  const html = renderPage(fs.readFileSync(TEMPLATE, 'utf8'), report, digest, fmtStamp(Date.now()));

  const out = path.resolve(options.out || `work-recap-${digest.range.from}-to-${digest.range.to}.html`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  if (options.cleanup) fs.rmSync(options.report, { force: true });
  console.log(`Wrote ${out}`);
  const { projects, chats, prompts, activeDays, activeMs, commits } = digest.totals;
  console.log(`Header numbers: ${projects} projects, ${chats} chats, ${prompts} requests, ${activeDays} active days, about ${fmtDuration(activeMs)} active, ${commits} commits.`);
}

try {
  main();
} catch (error) {
  console.error(`work-recap: ${error.message}`);
  process.exitCode = 2;
}
