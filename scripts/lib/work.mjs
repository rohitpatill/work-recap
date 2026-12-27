// The running tally of what one transcript did: time, tools, files, commits.

import { commitsReported, shellOutcomes } from './content.mjs';

// A gap longer than this between two records counts as time away.
const IDLE_MS = 5 * 60 * 1000;
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const WORKTREE_DIR = /[\\/]\.claude[\\/]worktrees[\\/].*$/;

export const bump = (map, key, by = 1) => map.set(key, (map.get(key) || 0) + by);
export const withoutWorktree = (cwd) => cwd.replace(WORKTREE_DIR, '');

export function newWork() {
  return {
    firstMs: null, lastMs: null, activeMs: 0, previousMs: null,
    toolCalls: 0, tools: new Map(), files: new Map(), commits: [], prs: [],
    skills: new Set(), models: new Set(), cwds: new Map(), branches: new Set(),
    shellCalls: new Set(), shellCommands: [], failedCalls: new Set(),
  };
}

export function touch(work, ms, record) {
  if (work.firstMs === null || ms < work.firstMs) work.firstMs = ms;
  if (work.lastMs === null || ms > work.lastMs) work.lastMs = ms;
  const gap = work.previousMs === null ? 0 : ms - work.previousMs;
  if (gap > 0 && gap <= IDLE_MS) work.activeMs += gap;
  if (work.previousMs === null || ms > work.previousMs) work.previousMs = ms;
  if (record.cwd) bump(work.cwds, withoutWorktree(record.cwd));
  if (record.gitBranch && record.gitBranch !== 'HEAD') work.branches.add(record.gitBranch);
}

export function absorbToolUse(work, block) {
  const input = block.input || {};
  work.toolCalls += 1;
  bump(work.tools, block.name);
  if (EDIT_TOOLS.has(block.name)) {
    const file = input.file_path || input.notebook_path;
    if (file) bump(work.files, file);
  } else if (SHELL_TOOLS.has(block.name)) {
    work.shellCalls.add(block.id);
    if (typeof input.command === 'string') work.shellCommands.push(input.command);
    const { commits, prs } = shellOutcomes(input.command);
    for (const subject of commits) work.commits.push({ subject, callId: block.id });
    for (const title of prs) work.prs.push({ title, callId: block.id });
  } else if (block.name === 'Skill' && input.skill) work.skills.add(input.skill);
}

function resultText(block) {
  if (typeof block.content === 'string') return block.content;
  if (!Array.isArray(block.content)) return '';
  return block.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n');
}

/** Reads tool results: which calls failed, and what git said it committed. */
export function absorbToolResults(work, record) {
  const content = record.message?.content;
  if (!Array.isArray(content)) return;
  for (const block of content) {
    if (block.type !== 'tool_result') continue;
    if (block.is_error) work.failedCalls.add(block.tool_use_id);
    if (!work.shellCalls.has(block.tool_use_id)) continue;
    for (const subject of commitsReported(resultText(block))) work.commits.push({ subject, callId: null });
  }
}

/** Drops what failed and repeats, leaving plain lists of subjects and titles. */
export function settle(work) {
  const succeeded = (item) => !work.failedCalls.has(item.callId);
  work.commits = [...new Set(work.commits.filter(succeeded).map((item) => item.subject))];
  work.prs = [...new Set(work.prs.filter(succeeded).map((item) => item.title))];
  return work;
}

export function mergeWork(into, from) {
  for (const [file, count] of from.files) bump(into.files, file, count);
  for (const [tool, count] of from.tools) bump(into.tools, tool, count);
  into.commits.push(...from.commits.map((subject) => ({ subject, callId: null })));
  into.prs.push(...from.prs.map((title) => ({ title, callId: null })));
  into.shellCommands.push(...from.shellCommands);
  into.toolCalls += from.toolCalls;
  if (into.firstMs === null || from.firstMs < into.firstMs) into.firstMs = from.firstMs;
  if (into.lastMs === null || from.lastMs > into.lastMs) into.lastMs = from.lastMs;
  if (into.cwds.size === 0) for (const [cwd, count] of from.cwds) bump(into.cwds, cwd, count);
}
