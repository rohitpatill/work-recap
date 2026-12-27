// Shapes collected chats into a digest small enough for a model to read:
// groups by project, applies filters and fits the turns to a size budget.

import path from 'node:path';
import { firstLine } from './content.mjs';
import { dayKey, daysBetween, fmtDay, fmtStamp, tzLabel, weekdayOf } from './dates.mjs';
import { renderText } from './format.mjs';
import { commitsInRange } from './git.mjs';

const OVERVIEW = { budget: 80000, prompt: 400, result: 600, files: 12, agents: 8, report: 220, task: 0, compaction: 0, commits: 100, repoFiles: 20 };
const DETAIL = { budget: 120000, prompt: 2000, result: 3000, files: 200, agents: 200, report: 3000, task: 600, compaction: 4000, commits: 400, repoFiles: 100 };
// Long ranges hold many chats, so the per-chat lists shrink to leave room for turns.
const CROWDED = [
  { chats: 30, files: 4, agents: 2, report: 120, commits: 20, repoFiles: 8 },
  { chats: 12, files: 6, agents: 3, report: 160, commits: 40, repoFiles: 12 },
];
const TURN_OVERHEAD = 50;
const MIN_TURN_CHARS = 180;
const SAMPLED = { prompt: 80, result: 110 };
const MAX_LISTED_DAYS = 62;
const MAX_BRANCHES = 6;
const MAX_REPO_PROBES = 5;
// Chats this short are shown whole even when longer ones are sampled.
const ALWAYS_WHOLE_TURNS = 6;
const MIN_SAMPLED_TURNS = 4;

export function clip(text, max) {
  if (!text || max <= 0) return null;
  const flat = String(text).replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

const lower = (text) => String(text || '').toLowerCase();
const slashed = (file) => String(file).replace(/\\/g, '/');

function relativeTo(cwd, file) {
  const base = slashed(cwd || '');
  const full = slashed(file);
  return base && lower(full).startsWith(`${lower(base)}/`) ? full.slice(base.length + 1) : full;
}

function matchesGrep(chat, needle) {
  const turns = chat.turns.filter((turn) => lower(turn.prompt).includes(needle) || lower(turn.result).includes(needle));
  if (turns.length) return { ...chat, turns };
  const haystack = [chat.title, ...chat.commits, ...chat.prs, ...chat.files.keys(), ...chat.agents.map((a) => a.description)];
  return haystack.some((text) => lower(text).includes(needle)) ? chat : null;
}

function applyFilters(chats, options) {
  let kept = chats;
  if (options.project) {
    const needle = lower(options.project);
    kept = kept.filter((chat) => lower(chat.cwd).includes(needle) || lower(chat.projectDir).includes(needle));
  }
  if (options.chats?.length) {
    kept = kept.filter((chat) => options.chats.some((prefix) => chat.id.startsWith(lower(prefix))));
  }
  if (options.grep) kept = kept.map((chat) => matchesGrep(chat, lower(options.grep))).filter(Boolean);
  return kept;
}

/** Evenly spaced picks that always keep the first and last item. */
function sample(items, keep) {
  if (items.length <= keep) return items;
  if (keep <= 1) return [items[items.length - 1]];
  const picked = [];
  for (let i = 0; i < keep; i += 1) picked.push(items[Math.round((i * (items.length - 1)) / (keep - 1))]);
  return picked;
}

/**
 * Text lengths per turn, and how many turns each chat may show. Short turns
 * ("yes", "continue") leave their unused share to long ones: the caps are
 * the largest that fit the room. Only when even short caps overflow are
 * turns sampled.
 */
function planTurns(chats, limits, room) {
  const turns = chats.flatMap((chat) => chat.turns);
  const size = (text, cap) => Math.min(text ? text.length : 0, cap);
  const cost = (scale) =>
    turns.reduce((sum, turn) => sum + TURN_OVERHEAD + size(turn.prompt, limits.prompt * scale) + size(turn.result, limits.result * scale), 0);
  const caps = (scale) => ({ prompt: Math.round(limits.prompt * scale), result: Math.round(limits.result * scale), keep: () => Infinity });

  if (cost(1) <= room) return caps(1);
  let low = MIN_TURN_CHARS / (limits.prompt + limits.result);
  if (cost(low) <= room) {
    let high = 1;
    for (let i = 0; i < 20; i += 1) {
      const middle = (low + high) / 2;
      if (cost(middle) <= room) low = middle;
      else high = middle;
    }
    return caps(low);
  }
  const affordable = Math.floor(room / (SAMPLED.prompt + SAMPLED.result + TURN_OVERHEAD));
  const share = (chat) => Math.round((affordable * chat.turns.length) / turns.length);
  return { ...SAMPLED, keep: (chat) => (chat.turns.length <= ALWAYS_WHOLE_TURNS ? Infinity : Math.max(MIN_SAMPLED_TURNS, share(chat))) };
}

function shapeTurns(chat, plan) {
  return sample(chat.turns, plan.keep(chat)).map((turn) => ({
    at: fmtStamp(turn.ms),
    asked: clip(turn.prompt, plan.prompt),
    done: clip(turn.result, plan.result),
    continued: turn.continued,
    images: turn.images,
    toolCalls: turn.toolCalls,
  }));
}

function shapeAgent(agent, limits) {
  return {
    id: agent.id,
    type: agent.type,
    description: clip(agent.description || agent.task, 120) || '(no description)',
    task: clip(agent.task, limits.task),
    report: clip(agent.report, limits.report),
    filesEdited: agent.files.size,
  };
}

function shapeChat(chat, range, limits) {
  const files = [...chat.files].sort((a, b) => b[1] - a[1]);
  return {
    id: chat.id.slice(0, 8),
    fullId: chat.id,
    title: clip(chat.title, 100),
    first: fmtStamp(chat.firstMs),
    last: fmtStamp(chat.lastMs),
    firstMs: chat.firstMs,
    days: [...chat.days.keys()].sort(),
    began: chat.startedMs !== null && chat.startedMs < range.fromMs ? fmtDay(chat.startedMs) : null,
    activeMs: chat.activeMs,
    prompts: chat.prompts,
    toolCalls: chat.toolCalls,
    branches: [...chat.branches].slice(0, MAX_BRANCHES),
    branchesTotal: chat.branches.size,
    models: [...chat.models],
    skills: [...chat.skills],
    files: files.slice(0, limits.files).map(([file, edits]) => ({ path: relativeTo(chat.cwd, file), edits })),
    filesTotal: files.length,
    commits: chat.commits,
    prs: chat.prs,
    agents: sample(chat.agents, limits.agents).map((agent) => shapeAgent(agent, limits)),
    agentsTotal: chat.agents.length,
    compactions: chat.compactions.length,
    compactionNotes: chat.compactions.map((note) => clip(note.text, limits.compaction)).filter(Boolean),
    turns: [],
    turnsTotal: chat.turns.length,
  };
}

/**
 * Git's own log for each repository the project's chats worked in (a chat
 * started in a parent folder often works in a repository below it).
 */
function repoLogs(folders, range) {
  const repos = new Map();
  for (const folder of [...new Set(folders)].slice(0, MAX_REPO_PROBES)) {
    const log = commitsInRange(folder, range);
    if (log && !repos.has(lower(log.top))) repos.set(lower(log.top), log);
  }
  return [...repos.values()];
}

function shapeRepo(log, limits) {
  const touched = new Map();
  for (const commit of log.commits) for (const file of commit.files) touched.set(file, (touched.get(file) || 0) + 1);
  const files = [...touched].sort((a, b) => b[1] - a[1]);
  return {
    path: log.top,
    total: log.commits.length,
    commits: log.commits.slice(-limits.commits).map(({ hash, date, subject }) => ({ hash, date, subject })),
    byAuthor: Boolean(log.author),
    files: files.slice(0, limits.repoFiles).map(([file, commits]) => ({ path: file, commits })),
    filesTotal: files.length,
  };
}

/**
 * Ties git's commits to the chats that made them. A subject parsed from a
 * command is a guess (helpers and scripts hide the message), so the test is
 * the other way round: a real subject belongs to a chat when it appears in
 * one of that chat's shell commands, or git reported it there.
 */
function confirmCommits(project, logs) {
  const subjects = [...new Set(logs.flatMap((log) => log.commits.map((commit) => firstLine(commit.subject))))].filter(Boolean);
  project.chats.forEach((chat, index) => {
    const reported = new Set(chat.commits);
    const typed = project.raw[index].shellCommands.join('\n');
    chat.commits = subjects.filter((subject) => reported.has(subject) || typed.includes(subject));
  });
}

function groupProjects(chats, shaped, range, limits, options) {
  const projects = new Map();
  chats.forEach((chat, index) => {
    const location = chat.cwd || chat.projectDir;
    const key = lower(slashed(location));
    if (!projects.has(key)) {
      projects.set(key, { name: path.win32.basename(slashed(location)) || location, path: location, prompts: 0, activeMs: 0, chats: [], raw: [], cwds: new Map() });
    }
    const project = projects.get(key);
    project.prompts += chat.prompts;
    project.activeMs += chat.activeMs;
    project.chats.push(shaped[index]);
    project.raw.push(chat);
    for (const [cwd, count] of chat.cwds) project.cwds.set(cwd, (project.cwds.get(cwd) || 0) + count);
  });

  // A project-wide commit list would mislead next to one filtered chat, so
  // under a chat or text filter git only confirms what the chats show.
  const gitUsed = options.git !== false;
  const gitShown = gitUsed && !options.chats?.length && !options.grep;
  return [...projects.values()]
    .sort((a, b) => b.prompts - a.prompts || b.activeMs - a.activeMs)
    .map(({ cwds, raw, ...project }) => {
      const folders = [project.path, ...[...cwds].sort((a, b) => b[1] - a[1]).map(([cwd]) => cwd)];
      const logs = gitUsed ? repoLogs(folders, range) : [];
      if (logs.length) confirmCommits({ chats: project.chats, raw }, logs);
      const commitCount = gitShown && logs.length
        ? logs.reduce((total, log) => total + log.commits.length, 0)
        : new Set(project.chats.flatMap((chat) => chat.commits)).size;
      project.chats.sort((a, b) => a.firstMs - b.firstMs);
      return { ...project, repos: gitShown ? logs.map((log) => shapeRepo(log, limits)) : [], gitShown, commitCount };
    });
}

function shapeDays(chats, range) {
  const days = new Map();
  for (const chat of chats) {
    for (const [date, prompts] of chat.days) {
      const day = days.get(date) || { prompts: 0, chats: 0 };
      days.set(date, { prompts: day.prompts + prompts, chats: day.chats + 1 });
    }
  }
  const every = daysBetween(range.fromMs, range.toMs);
  const listed = every.length <= MAX_LISTED_DAYS ? every : [...days.keys()].sort();
  return {
    active: days.size,
    list: listed.map((date) => ({
      date,
      weekday: weekdayOf(new Date(`${date}T12:00:00`).getTime()),
      prompts: days.get(date)?.prompts || 0,
      chats: days.get(date)?.chats || 0,
    })),
  };
}

function totalsOf(chats, projects, activeDays) {
  const sum = (pick) => chats.reduce((total, chat) => total + pick(chat), 0);
  return {
    projects: projects.length,
    chats: chats.length,
    prompts: sum((chat) => chat.prompts),
    activeDays,
    activeMs: sum((chat) => chat.activeMs),
    commits: projects.reduce((total, project) => total + project.commitCount, 0),
    filesEdited: new Set(chats.flatMap((chat) => [...chat.files.keys()].map(lower))).size,
    subagents: sum((chat) => chat.agents.length),
    toolCalls: sum((chat) => chat.toolCalls),
  };
}

export function buildDigest(collected, range, options = {}) {
  const chats = applyFilters(collected.chats, options);
  const crowded = options.detail ? null : CROWDED.find((tier) => chats.length > tier.chats);
  const limits = { ...(options.detail ? DETAIL : OVERVIEW), ...crowded };
  if (options.budget) limits.budget = options.budget;
  const shaped = chats.map((chat) => shapeChat(chat, range, limits));
  const projects = groupProjects(chats, shaped, range, limits, options);
  const days = shapeDays(chats, range);
  const digest = {
    range: {
      from: dayKey(range.fromMs),
      to: dayKey(range.toMs),
      fromLabel: `${fmtDay(range.fromMs)} ${fmtStamp(range.fromMs).slice(-5)}`,
      toLabel: `${fmtDay(range.toMs)} ${fmtStamp(range.toMs).slice(-5)}`,
      timezone: tzLabel(range.fromMs),
    },
    source: {
      root: options.root || null,
      chatsOnDisk: collected.scanned,
      chatsRead: collected.read,
      latestActivity: collected.latestMs ? fmtDay(collected.latestMs) : null,
    },
    filters: { project: options.project || null, chats: options.chats || [], grep: options.grep || null, detail: Boolean(options.detail) },
    totals: totalsOf(chats, projects, days.active),
    days: days.list,
    projects,
  };
  // Everything but the turns has a fixed size. Measure it, then let the turns
  // share what is left of the budget.
  const room = Math.max(limits.budget * 0.3, limits.budget - renderText(digest).length);
  const plan = planTurns(chats, limits, room);
  chats.forEach((chat, index) => {
    shaped[index].turns = shapeTurns(chat, plan);
  });
  return digest;
}
