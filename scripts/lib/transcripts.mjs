// Finds Claude Code transcripts on disk and streams their records.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

// Bookkeeping records are most of a transcript by size. Their "type" is the
// first key, so they can be dropped before paying for JSON.parse.
const BOOKKEEPING = new Set([
  'api-request', 'api-request-blob', 'api-request-route', 'api-request-shape',
  'agent-name', 'atis-latch', 'isolation-latch', 'mode', 'queue-operation',
  'last-prompt', 'relocated', 'tools-used', 'cost-state', 'denial-counts',
  'call-started', 'file-history-snapshot', 'file-history-delta', 'progress',
]);
const TYPE_PREFIX = /^\{"type":"([a-z-]+)"/;
const CHUNK_BYTES = 1 << 20;

export function projectsRoot(explicit) {
  if (explicit) return path.resolve(explicit);
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'projects');
}

function safeReaddir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function fileInfo(file) {
  const stat = fs.statSync(file);
  return { file, mtimeMs: stat.mtimeMs, bornMs: stat.birthtimeMs || stat.ctimeMs };
}

/**
 * One entry per chat, oldest file first. Order matters: a resumed or forked
 * chat copies earlier records, and the first file read keeps them.
 */
export function listChats(root) {
  const chats = [];
  for (const project of safeReaddir(root)) {
    if (!project.isDirectory()) continue;
    const dir = path.join(root, project.name);
    const looseAgents = [];
    const found = [];
    for (const entry of safeReaddir(dir)) {
      if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
      const info = fileInfo(path.join(dir, entry.name));
      const id = entry.name.slice(0, -'.jsonl'.length);
      if (id.startsWith('agent-')) looseAgents.push({ ...info, agentId: id.slice('agent-'.length), meta: {} });
      else found.push({ ...info, id, projectDir: project.name, sidecar: path.join(dir, id), looseAgents });
    }
    chats.push(...found);
  }
  return chats.sort((a, b) => a.bornMs - b.bornMs || a.id.localeCompare(b.id));
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

/** Subagent transcripts stored under <chat>/subagents, at any depth. */
export function listAgents(chat) {
  const agents = [];
  const walk = (dir) => {
    for (const entry of safeReaddir(dir)) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/^agent-.+\.jsonl$/.test(entry.name)) {
        const agentId = entry.name.slice('agent-'.length, -'.jsonl'.length);
        agents.push({ ...fileInfo(full), agentId, meta: readJson(full.replace(/\.jsonl$/, '.meta.json')) });
      }
    }
  };
  walk(path.join(chat.sidecar, 'subagents'));
  return agents.sort((a, b) => a.bornMs - b.bornMs || a.agentId.localeCompare(b.agentId));
}

/** The parent chat of an agent file kept beside the chats (older layout). */
export function parentOfLooseAgent(agent) {
  let parent = null;
  eachRecord(agent.file, (record) => {
    if (parent === null && record.sessionId) parent = record.sessionId;
    return parent !== null;
  });
  return parent;
}

/**
 * Calls onRecord for each parsed record. Reads in chunks because one chat can
 * be hundreds of MB. Returning true from onRecord stops early. skipLine may
 * reject a raw line before it is parsed. Returns the number of lines that
 * were not valid JSON (a chat still being written can end in a partial line).
 */
export function eachRecord(file, onRecord, skipLine) {
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(CHUNK_BYTES);
  const decoder = new StringDecoder('utf8');
  let rest = '';
  let badLines = 0;
  let stopped = false;

  const handle = (line) => {
    if (line.length < 2) return;
    const sniffed = TYPE_PREFIX.exec(line.length > 48 ? line.slice(0, 48) : line);
    if (sniffed && BOOKKEEPING.has(sniffed[1])) return;
    if (skipLine && skipLine(line)) return;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      badLines += 1;
      return;
    }
    if (record && typeof record === 'object' && onRecord(record) === true) stopped = true;
  };

  try {
    while (!stopped) {
      const read = fs.readSync(fd, buffer, 0, CHUNK_BYTES, null);
      if (read === 0) break;
      const text = rest + decoder.write(buffer.subarray(0, read));
      let start = 0;
      let newline;
      while (!stopped && (newline = text.indexOf('\n', start)) !== -1) {
        handle(text.slice(start, newline));
        start = newline + 1;
      }
      rest = text.slice(start);
    }
    if (!stopped) handle(rest + decoder.end());
  } finally {
    fs.closeSync(fd);
  }
  return badLines;
}
