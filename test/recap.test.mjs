import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { commitsReported, promptOf, shellOutcomes } from '../scripts/lib/content.mjs';
import { parseWhen, resolveRange } from '../scripts/lib/dates.mjs';
import { commitsInRange } from '../scripts/lib/git.mjs';
import { buildBusyFixture, buildFixture } from './fixtures.mjs';

const RECAP = fileURLToPath(new URL('../scripts/recap.mjs', import.meta.url));
const roots = [];

function run(root, ...args) {
  const result = spawnSync(process.execPath, [RECAP, '--root', root, '--no-git', ...args], {
    encoding: 'utf8',
    env: { ...process.env, TZ: 'Asia/Kolkata' },
  });
  return { ...result, json: () => JSON.parse(result.stdout) };
}

after(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })));

describe('a range over forked, long-lived and older chats', () => {
  let digest;
  let shop;
  before(() => {
    const root = buildFixture();
    roots.push(root);
    digest = run(root, '--from', '2026-03-10', '--to', '2026-03-11', '--format', 'json').json();
    shop = digest.projects.find((project) => project.name === 'shop');
  });

  test('counts only messages inside the range of a long-lived chat', () => {
    const chat = shop.chats.find((item) => item.id === 'aaaaaaaa');
    assert.deepEqual(chat.turns.map((turn) => turn.asked), ['add coupon support', 'now fix rounding']);
    assert.equal(chat.began, 'Sun 1 Mar 2026');
  });

  test('reads the range in local time, not UTC', () => {
    // 19:00 UTC on the 9th is 00:30 on the 10th in Kolkata; 18:00 UTC is still the 9th.
    const asked = shop.chats.flatMap((chat) => chat.turns.map((turn) => turn.asked));
    assert.ok(asked.includes('add coupon support'));
    assert.ok(!asked.includes('asked just before midnight'));
    assert.equal(digest.days.find((day) => day.date === '2026-03-10').prompts, 4);
  });

  test('counts records copied into a fork once', () => {
    const fork = shop.chats.find((item) => item.id === 'bbbbbbbb');
    assert.deepEqual(fork.turns.map((turn) => turn.asked), ['fork only question']);
    assert.equal(digest.totals.prompts, 4);
    assert.equal(digest.totals.chats, 3);
  });

  test('ignores tool output, harness notices and housekeeping commands', () => {
    const asked = digest.projects.flatMap((project) => project.chats.flatMap((chat) => chat.turns.map((turn) => turn.asked)));
    assert.deepEqual(asked.sort(), ['add a rate limiter', 'add coupon support', 'fork only question', 'now fix rounding']);
  });

  test('pairs each request with the last reply of its turn', () => {
    const chat = shop.chats.find((item) => item.id === 'aaaaaaaa');
    assert.deepEqual(chat.turns.map((turn) => turn.done), ['Coupons added and committed.', 'Rounding fixed.']);
  });

  test('lists edited files, the commits that worked and the ones git reported', () => {
    const chat = shop.chats.find((item) => item.id === 'aaaaaaaa');
    assert.deepEqual(chat.files.map((file) => file.path).sort(), ['src/cart.js', 'test/totals.test.js']);
    assert.deepEqual(chat.commits.sort(), ['Add coupons', 'Tag the release']);
  });

  test('links a subagent to its chat with its description and report', () => {
    const [agent] = shop.chats.find((item) => item.id === 'aaaaaaaa').agents;
    assert.equal(agent.description, 'Check totals');
    assert.equal(agent.report, 'Totals verified in 3 cases.');
    assert.equal(agent.filesEdited, 1);
  });

  test('reads older transcripts and takes the project path from the records', () => {
    const api = digest.projects.find((project) => project.name === 'api');
    assert.equal(api.path, '/home/u/api');
    assert.equal(api.chats[0].title, 'Rate limiter');
    assert.equal(api.chats[0].turns[0].done, 'Limiter added.');
  });

  test('uses the chat title and the launch folder', () => {
    assert.equal(shop.path, 'C:\\work\\shop');
    assert.deepEqual(shop.chats.map((chat) => chat.title), ['Checkout rewrite', 'Checkout rewrite (fork)']);
  });
});

describe('filters and output', () => {
  let root;
  before(() => {
    root = buildFixture();
    roots.push(root);
  });

  test('prints a readable text digest by default', () => {
    const { stdout, status } = run(root, '--from', '2026-03-10', '--to', '2026-03-11');
    assert.equal(status, 0);
    assert.match(stdout, /Range: Tue 10 Mar 2026 00:00 to Wed 11 Mar 2026 23:59 \(local time, UTC\+05:30\)/);
    assert.match(stdout, /-- CHAT aaaaaaaa {2}"Checkout rewrite"/);
    assert.match(stdout, /ASKED: add coupon support/);
    assert.match(stdout, /This chat began on Sun 1 Mar 2026, before the range/);
  });

  test('narrows by project, chat and text', () => {
    const byProject = run(root, '--from', '2026-03-10', '--to', '2026-03-11', '--project', 'api', '--format', 'json').json();
    assert.deepEqual(byProject.projects.map((project) => project.name), ['api']);
    const byChat = run(root, '--from', '2026-03-10', '--to', '2026-03-11', '--chat', 'bbbbbbbb', '--format', 'json').json();
    assert.equal(byChat.totals.chats, 1);
    assert.equal(byChat.totals.prompts, 1);
    const byText = run(root, '--from', '2026-03-10', '--to', '2026-03-11', '--grep', 'ROUNDING', '--format', 'json').json();
    assert.deepEqual(byText.projects[0].chats[0].turns.map((turn) => turn.asked), ['now fix rounding']);
  });

  test('writes the digest to a file when asked', () => {
    const out = path.join(root, 'out', 'digest.txt');
    const { stdout, status } = run(root, '--from', '2026-03-10', '--to', '2026-03-11', '--out', out);
    assert.equal(status, 0);
    assert.match(stdout, /^Wrote the digest to .*digest\.txt \(\d+ characters, \d+ lines\)/);
    assert.match(fs.readFileSync(out, 'utf8'), /^WORK DIGEST\n/);
  });

  test('says so when nothing matches, without failing', () => {
    const { stdout, status } = run(root, '--from', '2025-01-01', '--to', '2025-01-02');
    assert.equal(status, 0);
    assert.match(stdout, /No Claude Code activity matched/);
    const missing = run(path.join(root, 'nowhere'), '--from', 'today');
    assert.equal(missing.status, 0);
    assert.match(missing.stdout, /No chats were found/);
  });

  test('rejects bad input with a short message', () => {
    const noFrom = run(root);
    assert.equal(noFrom.status, 2);
    assert.match(noFrom.stderr, /--from is required/);
    assert.match(run(root, '--from', 'someday').stderr, /Cannot read the date "someday"/);
    assert.match(run(root, '--from', 'today', '--wat').stderr, /Unknown option/);
  });

  test('keeps a busy chat inside the size budget by shortening, then sampling', () => {
    const busy = buildBusyFixture(300);
    roots.push(busy);
    const shortened = run(busy, '--from', '2026-03-10', '--to', '2026-03-10', '--budget', '80000').stdout;
    assert.ok(shortened.length < 90000, `got ${shortened.length}`);
    assert.match(shortened, /Turns \(300\):/);
    const sampled = run(busy, '--from', '2026-03-10', '--to', '2026-03-10', '--budget', '6000').stdout;
    assert.ok(sampled.length < 9000, `got ${sampled.length}`);
    assert.match(sampled, /Turns \(\d+ of 300, evenly sampled\):/);
    assert.match(sampled, /request 0 /);
    assert.match(sampled, /request 299 /);
  });
});

describe('dates', () => {
  const now = new Date(2026, 2, 11, 15, 0); // Wed 11 Mar 2026, 15:00 local
  const day = (when, end) => {
    const date = parseWhen(when, now, end);
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${date.getHours()}:${date.getMinutes()}`;
  };

  test('understands relative days and weekdays', () => {
    assert.equal(day('today'), '2026-3-11 0:0');
    assert.equal(day('today', true), '2026-3-11 23:59');
    assert.equal(day('yesterday'), '2026-3-10 0:0');
    assert.equal(day('7d'), '2026-3-4 0:0');
    assert.equal(day('week'), '2026-3-9 0:0');
    assert.equal(day('month'), '2026-3-1 0:0');
    assert.equal(day('sunday'), '2026-3-8 0:0');
    assert.equal(day('last-sunday'), '2026-3-8 0:0');
    assert.equal(day('wednesday'), '2026-3-11 0:0');
    assert.equal(day('last-wed'), '2026-3-4 0:0');
    assert.equal(day('3h'), '2026-3-11 12:0');
  });

  test('understands calendar dates and times', () => {
    assert.equal(day('2026-02-28'), '2026-2-28 0:0');
    assert.equal(day('2026-02-28', true), '2026-2-28 23:59');
    assert.equal(day('2026-02-28T09:30'), '2026-2-28 9:30');
    assert.equal(parseWhen('2026-02-28T09:30:00Z', now).toISOString(), '2026-02-28T09:30:00.000Z');
  });

  test('refuses a range that ends before it starts', () => {
    assert.throws(() => resolveRange('today', 'yesterday', now), /after it ends/);
    assert.throws(() => parseWhen('fortnight', now), /Cannot read the date/);
  });
});

describe('reading single records', () => {
  test('finds commit subjects in every quoting style', () => {
    assert.deepEqual(shellOutcomes(`git add . && git commit -m "Fix \\"quoted\\" bug" && git push`).commits, ['Fix "quoted" bug']);
    assert.deepEqual(shellOutcomes("git commit -am 'Single quotes'").commits, ['Single quotes']);
    assert.deepEqual(shellOutcomes('git commit -m "$(cat <<\'EOF\'\nHeredoc subject\n\nBody line\nEOF\n)"').commits, ['Heredoc subject']);
    assert.deepEqual(shellOutcomes("git commit -m @'\nHere-string subject\n'@").commits, ['Here-string subject']);
    assert.deepEqual(shellOutcomes('git commit -m "One" && git -C ../lib commit --message="Two"').commits, ['One', 'Two']);
    assert.deepEqual(shellOutcomes('save() { git commit -m "$1"; }').commits, []);
    assert.deepEqual(shellOutcomes('git status').commits, []);
  });

  test('finds pull request titles and commits that git reported', () => {
    assert.deepEqual(shellOutcomes('gh pr create --title "Add coupons" --body "x"').prs, ['Add coupons']);
    assert.deepEqual(commitsReported('[main (root-commit) 1a2b3c4] First\n[feature/x 9f8e7d6] Second\n[not a commit] line'), ['First', 'Second']);
    assert.deepEqual(shellOutcomes('git commit -m "Co-Authored-By: Someone <a@b.c>"').commits, []);
  });

  test('tells typed prompts from everything else', () => {
    const user = (content, extra) => ({ type: 'user', message: { role: 'user', content }, ...extra });
    assert.equal(promptOf(user('ship it')).text, 'ship it');
    assert.equal(promptOf(user('<command-name>/review</command-name><command-args>main</command-args>')).text, '/review main');
    assert.equal(promptOf(user('<command-name>/compact</command-name>')), null);
    assert.equal(promptOf(user('[Request interrupted by user]')), null);
    assert.equal(promptOf(user('report', { origin: { kind: 'peer' } })), null);
    assert.equal(promptOf(user([{ type: 'tool_result', tool_use_id: 't', content: 'x' }])), null);
    assert.deepEqual(promptOf(user([{ type: 'image' }])), { text: '[image only]', images: 1 });
  });
});

describe('git log', () => {
  const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe', encoding: 'utf8' });

  test('lists the commits made inside the range', (t) => {
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'work-recap-repo-'));
    roots.push(repo);
    try {
      git(repo, 'init', '-q');
    } catch {
      t.skip('git is not installed');
      return;
    }
    git(repo, 'config', 'user.email', 'tester@example.com');
    git(repo, 'config', 'user.name', 'Tester');
    const commit = (subject, date) =>
      execFileSync('git', ['-C', repo, 'commit', '-q', '--allow-empty', '-m', subject], {
        env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
      });
    commit('Before the range', '2026-03-01T10:00:00Z');
    commit('Inside the range', '2026-03-10T10:00:00Z');
    const range = { fromMs: Date.parse('2026-03-09T00:00:00Z'), toMs: Date.parse('2026-03-11T00:00:00Z') };
    const log = commitsInRange(repo, range);
    assert.deepEqual(log.commits.map((item) => item.subject), ['Inside the range']);
    assert.deepEqual(log.commits[0].files, []);

    // A commit made through a shell helper is tied to its chat by its subject.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'work-recap-tied-'));
    roots.push(root);
    const record = (type, extra) => ({ type, uuid: `u-${Math.random()}`, sessionId: 's1', cwd: repo, timestamp: '2026-03-10T10:00:00.000Z', ...extra });
    const lines = [
      record('user', { origin: { kind: 'human' }, message: { role: 'user', content: 'commit it' } }),
      record('assistant', { message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'c(){ git commit -q -m "$1"; }; c "Inside the range"; git commit -m "Never happened"' } }] } }),
    ];
    const dir = path.join(root, repo.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 's1.jsonl'), lines.map((line) => JSON.stringify(line)).join('\n'));
    const result = spawnSync(process.execPath, [RECAP, '--root', root, '--from', '2026-03-09', '--to', '2026-03-11', '--format', 'json'], { encoding: 'utf8' });
    const [project] = JSON.parse(result.stdout).projects;
    assert.deepEqual(project.chats[0].commits, ['Inside the range']);
    assert.equal(project.repos[0].total, 1);
    assert.equal(project.commitCount, 1);
    assert.equal(commitsInRange(path.join(repo, 'missing'), range), null);
  });
});

describe('the HTML page', () => {
  const RENDER = fileURLToPath(new URL('../scripts/render.mjs', import.meta.url));
  let root;
  let folder;
  const render = (report, ...args) => {
    const file = path.join(folder, 'report.json');
    fs.writeFileSync(file, JSON.stringify(report));
    return spawnSync(process.execPath, [RENDER, '--report', file, '--root', root, ...args], {
      encoding: 'utf8', cwd: folder, env: { ...process.env, TZ: 'Asia/Kolkata' },
    });
  };
  const topic = { title: 'Coupons & <b>totals</b>', status: 'done', summary: 'Edited `src/cart.js`.', details: ['Added coupons'], chats: [{ id: 'aaaaaaaa', title: 'Checkout rewrite' }] };

  before(() => {
    root = buildFixture();
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'work-recap-out-'));
    roots.push(root, folder);
  });

  test('is written to the current folder with numbers measured from the transcripts', () => {
    const result = render({ from: '2026-03-10', to: '2026-03-11', headline: 'A week.', projects: [{ name: 'shop', topics: [topic] }] }, '--cleanup');
    assert.equal(result.status, 0, result.stderr);
    const out = path.join(folder, 'work-recap-2026-03-10-to-2026-03-11.html');
    const html = fs.readFileSync(out, 'utf8');
    assert.match(html, /<title>Work recap: 10 Mar to 11 Mar 2026<\/title>/);
    assert.match(html, /<li><b>4<\/b><span>Requests made<\/span><\/li>/);
    assert.match(html, /<li><b>3<\/b><span>Chats<\/span><\/li>/);
    assert.match(html, /Coupons &amp; &lt;b&gt;totals&lt;\/b&gt;/);
    assert.match(html, /Edited <code>src\/cart\.js<\/code>\./);
    assert.match(html, /<span class="badge done">Done<\/span>/);
    assert.ok(!html.includes('{{'));
    assert.ok(!fs.existsSync(path.join(folder, 'report.json')), 'the temporary report is removed');
  });

  test('lists every problem in a bad report and writes nothing', () => {
    const result = render({ projects: [{ name: 'shop', topics: [{ ...topic, status: 'finished', summary: '' }] }] }, '--out', 'bad.html');
    assert.equal(result.status, 2);
    assert.match(result.stderr, /from must be/);
    assert.match(result.stderr, /topics\[0\]\.summary must be text/);
    assert.match(result.stderr, /status must be one of: done, in-progress, explored, blocked, dropped/);
    assert.ok(!fs.existsSync(path.join(folder, 'bad.html')));
  });
});
