// Reduces each chat to the work done inside a time range.
//
// Three rules make the result trustworthy:
// 1. Filter on each record's own timestamp. A chat can stay in use for months,
//    so its creation date says little about when work happened.
// 2. Count every record once. Resuming or forking a chat copies its history
//    into a new file with the same record ids.
// 3. Compare in epoch milliseconds. Transcripts store UTC, people ask in local
//    time.

import { INJECTED_BLOCKS, promptOf } from './content.mjs';
import { dayKey } from './dates.mjs';
import { eachRecord, listAgents, listChats, parentOfLooseAgent } from './transcripts.mjs';
import { absorbToolResults, absorbToolUse, bump, mergeWork, newWork, settle, touch, withoutWorktree } from './work.mjs';

const CONVERSATION = new Set(['user', 'assistant', 'system']);
const SNIFF_MIN_CHARS = 4096;
const STAMP_KEY = /"timestamp":"(\d{4}-\d\d-\d\dT[\d:.]+Z)"/g;

// Claude Code names a project folder after the launch directory, with every
// character that is not a letter or digit turned into "-".
const encodePath = (cwd) => cwd.replace(/[^a-zA-Z0-9]/g, '-');

/**
 * Rejects a long raw line when every timestamp key in it lies outside the
 * range. The record's own timestamp is one of those keys, so nothing in range
 * is ever dropped, and old tool output is skipped without parsing it.
 */
function outOfRange(range, onStamp) {
  return (line) => {
    if (line.length < SNIFF_MIN_CHARS) return false;
    let found = false;
    STAMP_KEY.lastIndex = 0;
    for (let match = STAMP_KEY.exec(line); match; match = STAMP_KEY.exec(line)) {
      const ms = Date.parse(match[1]);
      if (ms >= range.fromMs && ms <= range.toMs) return false;
      found = true;
      onStamp(ms);
    }
    return found;
  };
}

/** In-range, not-yet-seen records of one transcript, with their time. */
function eachFresh(file, range, seen, onFresh, onAny = () => {}) {
  const skip = outOfRange(range, (ms) => onAny(null, ms));
  return eachRecord(file, (record) => {
    if (!CONVERSATION.has(record.type)) return onAny(record, null);
    const ms = Date.parse(record.timestamp);
    if (!Number.isFinite(ms)) return undefined;
    onAny(record, ms);
    if (ms < range.fromMs || ms > range.toMs) return undefined;
    if (record.uuid) {
      if (seen.has(record.uuid)) return undefined;
      seen.add(record.uuid);
    }
    return onFresh(record, ms);
  }, skip);
}

function collectAgent(agent, range, seen) {
  const work = newWork();
  let task = null;
  let handback = null;
  let lastText = null;
  eachFresh(agent.file, range, seen, (record, ms) => {
    touch(work, ms, record);
    const content = record.message?.content;
    if (record.type === 'user') {
      if (task === null && typeof content === 'string') task = content;
      absorbToolResults(work, record);
    } else if (record.type === 'assistant' && Array.isArray(content)) {
      for (const block of content) {
        if (block.type === 'text' && block.text.trim()) lastText = block.text;
        if (block.type !== 'tool_use') continue;
        if (block.name === 'SubagentHandback' && block.input?.message) handback = block.input.message;
        else absorbToolUse(work, block);
      }
    }
  });
  if (work.firstMs === null) return null;
  return {
    ...settle(work),
    id: agent.agentId,
    type: agent.meta.agentType || 'agent',
    description: agent.meta.description || null,
    task,
    report: handback || lastText,
  };
}

function collectChat(chat, range, seen) {
  const work = newWork();
  const result = {
    id: chat.id, file: chat.file, projectDir: chat.projectDir, startedMs: null, homeCwd: null,
    customTitle: null, aiTitle: null, summaryTitle: null,
    turns: [], days: new Map(), compactions: [], agentHints: new Map(), badLines: 0,
  };
  let turn = null;
  let lastPrompt = null;

  const openTurn = (ms, prompt, continued) => {
    turn = { ms, prompt: prompt?.text ?? null, images: prompt?.images ?? 0, result: null, toolCalls: 0, continued };
    result.turns.push(turn);
    return turn;
  };

  const onAny = (record, ms) => {
    if (ms !== null && (result.startedMs === null || ms < result.startedMs)) result.startedMs = ms;
    if (record === null) return;
    if (record.type === 'custom-title' && record.customTitle) result.customTitle = record.customTitle;
    else if (record.type === 'ai-title' && record.aiTitle) result.aiTitle = record.aiTitle;
    else if (record.type === 'summary' && record.summary) result.summaryTitle ??= record.summary;
    if (ms === null) return;
    if (!result.homeCwd && record.cwd && encodePath(record.cwd) === chat.projectDir) result.homeCwd = record.cwd;
    // Remembered even outside the range, so work that continues an earlier
    // request can still say what was asked.
    if (record.type === 'user' && ms <= range.toMs) lastPrompt = promptOf(record) || lastPrompt;
  };

  const onUser = (record, ms, day) => {
    const content = record.message?.content;
    if (record.isCompactSummary && typeof content === 'string') result.compactions.push({ ms, text: content.replace(INJECTED_BLOCKS, ' ').replace(/<[a-z-]+>[^<]{0,200}<\/[a-z-]+>/g, ' ') });
    if (record.toolUseResult?.agentId) result.agentHints.set(record.toolUseResult.agentId, record.toolUseResult);
    absorbToolResults(work, record);
    const prompt = promptOf(record);
    if (!prompt) return;
    openTurn(ms, prompt, false);
    bump(result.days, day);
  };

  const onAssistant = (record, ms) => {
    const content = record.message?.content;
    if (record.isApiErrorMessage || !Array.isArray(content)) return;
    if (record.message.model && record.message.model !== '<synthetic>') work.models.add(record.message.model);
    for (const block of content) {
      if (block.type === 'text' && block.text.trim() && !record.isSidechain) {
        (turn || openTurn(ms, lastPrompt, true)).result = block.text;
      } else if (block.type === 'tool_use') {
        absorbToolUse(work, block);
        if (!record.isSidechain) (turn || openTurn(ms, lastPrompt, true)).toolCalls += 1;
      }
    }
  };

  const onFresh = (record, ms) => {
    touch(work, ms, record);
    const day = dayKey(ms);
    if (!result.days.has(day)) result.days.set(day, 0);
    if (record.type === 'user') onUser(record, ms, day);
    else if (record.type === 'assistant') onAssistant(record, ms);
  };

  result.badLines = eachFresh(chat.file, range, seen, onFresh, onAny);
  return { result, work };
}

function mostCommon(map) {
  let best = null;
  for (const [key, count] of map) if (best === null || count > map.get(best)) best = key;
  return best;
}

function finishChat({ result, work }, agents) {
  for (const agent of agents) {
    agent.description ||= result.agentHints.get(agent.id)?.description || null;
    mergeWork(work, agent);
  }
  if (work.firstMs === null) return null;
  settle(work);
  const { agentHints, homeCwd, ...rest } = result;
  const firstPrompt = result.turns.find((turn) => turn.prompt && !turn.continued)?.prompt;
  return {
    ...rest,
    ...work,
    agents,
    cwd: homeCwd ? withoutWorktree(homeCwd) : mostCommon(work.cwds),
    title: result.customTitle || result.aiTitle || result.summaryTitle || firstPrompt || '(untitled chat)',
    prompts: result.turns.filter((turn) => !turn.continued).length,
  };
}

function attachLooseAgents(chats) {
  const byChat = new Map();
  for (const agents of new Set(chats.map((chat) => chat.looseAgents))) {
    for (const agent of agents) {
      const parent = parentOfLooseAgent(agent);
      if (!parent) continue;
      if (!byChat.has(parent)) byChat.set(parent, []);
      byChat.get(parent).push(agent);
    }
  }
  return byChat;
}

/**
 * Every chat with activity in the range. Cost: one pass over each transcript
 * modified since the range start; memory holds one id per in-range record.
 */
export function collect(root, range) {
  const all = listChats(root);
  const candidates = all.filter((chat) => chat.mtimeMs >= range.fromMs);
  const looseAgents = attachLooseAgents(candidates);
  const seen = new Set();
  const chats = [];
  for (const chat of candidates) {
    const partial = collectChat(chat, range, seen);
    const agentFiles = [...listAgents(chat), ...(looseAgents.get(chat.id) || [])];
    const agents = agentFiles
      .filter((agent) => agent.mtimeMs >= range.fromMs)
      .map((agent) => collectAgent(agent, range, seen))
      .filter(Boolean);
    const finished = finishChat(partial, agents);
    if (finished) chats.push(finished);
  }
  const latestMs = all.reduce((latest, chat) => Math.max(latest, chat.mtimeMs), 0);
  return { chats, scanned: all.length, read: candidates.length, latestMs };
}
