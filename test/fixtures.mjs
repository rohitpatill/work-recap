// Builds a small, made-up transcript folder that reproduces the awkward
// shapes found in real ones. No real chat data is used in tests.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CHAT_A = 'aaaaaaaa-0000-4000-8000-000000000001';
export const CHAT_B = 'bbbbbbbb-0000-4000-8000-000000000002';
export const CHAT_C = 'cccccccc-0000-4000-8000-000000000003';
export const SHOP = 'C:\\work\\shop';

let counter = 0;
const nextId = () => `uuid-${String((counter += 1)).padStart(4, '0')}`;

const base = (sessionId, cwd, timestamp) => ({ uuid: nextId(), timestamp, sessionId, cwd, gitBranch: 'main', isSidechain: false });

export const human = (sessionId, cwd, timestamp, text) => ({
  ...base(sessionId, cwd, timestamp), type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: text },
});
export const reply = (sessionId, cwd, timestamp, text) => ({
  ...base(sessionId, cwd, timestamp), type: 'assistant', message: { role: 'assistant', model: 'claude-test', content: [{ type: 'text', text }] },
});
export const toolUse = (sessionId, cwd, timestamp, id, name, input) => ({
  ...base(sessionId, cwd, timestamp), type: 'assistant', message: { role: 'assistant', model: 'claude-test', content: [{ type: 'tool_use', id, name, input }] },
});
export const toolResult = (sessionId, cwd, timestamp, id, text, extra = {}) => ({
  ...base(sessionId, cwd, timestamp), type: 'user', ...extra.record,
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: text, is_error: Boolean(extra.isError) }] },
});

function write(file, records) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
}

function longLivedChat() {
  const at = (stamp) => [CHAT_A, SHOP, stamp];
  const inRange = [
    human(...at('2026-03-09T19:00:00.000Z'), 'add coupon support'),
    toolUse(...at('2026-03-09T19:00:10.000Z'), 't1', 'Edit', { file_path: `${SHOP}\\src\\cart.js` }),
    toolResult(...at('2026-03-09T19:00:11.000Z'), 't1', 'ok'),
    toolUse(...at('2026-03-09T19:00:20.000Z'), 't2', 'Bash', { command: 'git add -A && git commit -q -m "Add coupons"' }),
    toolResult(...at('2026-03-09T19:00:21.000Z'), 't2', ''),
    toolUse(...at('2026-03-09T19:00:30.000Z'), 't3', 'Bash', { command: 'git commit -m "Broken commit"' }),
    toolResult(...at('2026-03-09T19:00:31.000Z'), 't3', 'error: nothing to commit', { isError: true }),
    toolUse(...at('2026-03-09T19:00:40.000Z'), 't4', 'Bash', { command: 'python release.py' }),
    toolResult(...at('2026-03-09T19:00:41.000Z'), 't4', 'building\n[main 9f8e7d6] Tag the release\n 1 file changed'),
    toolUse(...at('2026-03-09T19:00:50.000Z'), 't5', 'Agent', { description: 'Check totals', prompt: 'Verify totals' }),
    toolResult(...at('2026-03-09T19:00:51.000Z'), 't5', 'launched', { record: { toolUseResult: { agentId: 'ag1', description: 'Check totals' } } }),
    { ...human(...at('2026-03-09T19:01:00.000Z'), '<task-notification>agent done</task-notification>'), origin: { kind: 'task-notification' } },
    { ...human(...at('2026-03-09T19:01:01.000Z'), 'a note the harness wrote'), isMeta: true },
    reply(...at('2026-03-09T19:01:10.000Z'), 'Coupons added and committed.'),
    human(...at('2026-03-10T08:00:00.000Z'), 'now fix rounding'),
    reply(...at('2026-03-10T08:00:30.000Z'), 'Rounding fixed.'),
  ];
  const records = [
    { type: 'custom-title', customTitle: 'Checkout rewrite', sessionId: CHAT_A },
    human(...at('2026-03-01T10:00:00.000Z'), 'old request about login'),
    reply(...at('2026-03-01T10:00:30.000Z'), 'old answer'),
    human(...at('2026-03-09T18:00:00.000Z'), 'asked just before midnight'),
    { type: 'queue-operation', operation: 'enqueue', timestamp: '2026-03-09T19:00:00.000Z', sessionId: CHAT_A, content: 'add coupon support' },
    ...inRange,
    human(...at('2026-03-12T05:00:00.000Z'), 'a later request'),
  ];
  return { records, inRange };
}

function subagent() {
  const at = (stamp) => [CHAT_A, SHOP, stamp];
  const mark = (record) => ({ ...record, isSidechain: true, agentId: 'ag1' });
  return [
    mark({ ...human(...at('2026-03-09T19:00:52.000Z'), 'Verify totals'), origin: undefined }),
    mark(toolUse(...at('2026-03-09T19:00:53.000Z'), 's1', 'Write', { file_path: `${SHOP}\\test\\totals.test.js`, content: 'x' })),
    mark(toolResult(...at('2026-03-09T19:00:54.000Z'), 's1', 'ok')),
    mark(toolUse(...at('2026-03-09T19:00:55.000Z'), 's2', 'SubagentHandback', { message: 'Totals verified in 3 cases.' })),
  ];
}

/** An older transcript shape: no origin field, block content, inline sidechain. */
function olderChat() {
  const cwd = '/home/u/api';
  const at = (stamp) => [CHAT_C, cwd, stamp];
  const blocks = (text) => [{ type: 'text', text }];
  return [
    { type: 'summary', summary: 'Rate limiter', leafUuid: 'x' },
    { ...human(...at('2026-03-10T10:00:00.000Z'), ''), origin: undefined, message: { role: 'user', content: blocks('<command-name>/clear</command-name>') } },
    { ...human(...at('2026-03-10T10:01:00.000Z'), ''), origin: undefined, message: { role: 'user', content: blocks('add a rate limiter <system-reminder>hidden</system-reminder>') } },
    { ...human(...at('2026-03-10T10:01:05.000Z'), 'sidechain prompt'), origin: undefined, isSidechain: true },
    { ...reply(...at('2026-03-10T10:01:06.000Z'), 'sidechain reply'), isSidechain: true },
    reply(...at('2026-03-10T10:02:00.000Z'), 'Limiter added.'),
  ];
}

/** Writes the fixture and returns its root folder. */
export function buildFixture() {
  counter = 0;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'work-recap-test-'));
  const shop = path.join(root, 'C--work-shop');
  const { records, inRange } = longLivedChat();
  write(path.join(shop, `${CHAT_A}.jsonl`), records);
  write(path.join(shop, CHAT_A, 'subagents', 'agent-ag1.jsonl'), subagent());
  fs.writeFileSync(path.join(shop, CHAT_A, 'subagents', 'agent-ag1.meta.json'), JSON.stringify({ agentType: 'general-purpose', description: 'Check totals' }));

  // A fork: the parent's records copied in, then one exchange of its own.
  const fork = [
    { type: 'custom-title', customTitle: 'Checkout rewrite (fork)', sessionId: CHAT_B },
    ...inRange,
    human(CHAT_B, SHOP, '2026-03-10T09:00:00.000Z', 'fork only question'),
    reply(CHAT_B, SHOP, '2026-03-10T09:00:20.000Z', 'fork answer'),
  ];
  write(path.join(shop, `${CHAT_B}.jsonl`), fork);
  fs.appendFileSync(path.join(shop, `${CHAT_B}.jsonl`), '{"parentUuid":"cut off mid wri');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(path.join(shop, `${CHAT_B}.jsonl`), later, later);

  write(path.join(root, '-home-u-api', `${CHAT_C}.jsonl`), olderChat());
  return root;
}

/** One chat with many long turns, for the size budget. */
export function buildBusyFixture(turns) {
  counter = 0;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'work-recap-busy-'));
  const records = [];
  for (let i = 0; i < turns; i += 1) {
    const minute = String(i % 60).padStart(2, '0');
    const hour = String(Math.floor(i / 60)).padStart(2, '0');
    records.push(human(CHAT_A, SHOP, `2026-03-10T${hour}:${minute}:00.000Z`, `request ${i} ${'words '.repeat(120)}`));
    records.push(reply(CHAT_A, SHOP, `2026-03-10T${hour}:${minute}:30.000Z`, `answer ${i} ${'detail '.repeat(160)}`));
  }
  write(path.join(root, 'C--work-shop', `${CHAT_A}.jsonl`), records);
  return root;
}
