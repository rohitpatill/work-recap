// Asks git which commits were really made in the range. Commands seen in a
// chat miss commits made by scripts or by hand, so git is the source of truth
// wherever the project folder is still a repository.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const TIMEOUT_MS = 8000;
const FIELD = '\x1f';
const RECORD = '\x1e';

function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, '-c', 'core.quotePath=false', ...args], {
    maxBuffer: 64 * 1024 * 1024,
    encoding: 'utf8',
    timeout: TIMEOUT_MS,
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  }).trim();
}

/**
 * Commits by this repository's configured author inside the range, on any
 * branch, oldest first, each with the files it changed, plus the
 * repository's top folder. Null when the folder is gone or
 * is not inside a git repository.
 */
export function commitsInRange(cwd, range) {
  if (!cwd || !fs.existsSync(cwd)) return null;
  try {
    const top = git(cwd, ['rev-parse', '--show-toplevel']);
    let author = '';
    try {
      author = git(cwd, ['config', 'user.email']);
    } catch {
      // No configured author: list every commit in the range.
    }
    const args = [
      'log', '--all', '--no-merges', '--reverse', '--date=short', '--name-only',
      `--since=${new Date(range.fromMs).toISOString()}`,
      `--until=${new Date(range.toMs).toISOString()}`,
      `--format=${RECORD}%h${FIELD}%ad${FIELD}%s`,
    ];
    if (author) args.push('--fixed-strings', `--author=${author}`);
    const out = git(cwd, args);
    const commits = out.split(RECORD).filter((chunk) => chunk.trim()).map((chunk) => {
      const [head, ...rest] = chunk.split('\n');
      const [hash, date, subject] = head.split(FIELD);
      return { hash, date, subject, files: rest.map((line) => line.trim()).filter(Boolean) };
    });
    return { top, commits, author: author || null };
  } catch {
    return null;
  }
}
