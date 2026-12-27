#!/usr/bin/env node
// Summarises the Claude Code work done on this machine in a time range.
// Reads transcripts only; never writes to them.

import fs from 'node:fs';
import path from 'node:path';

import { collect } from './lib/collect.mjs';
import { resolveRange, WHEN_HELP } from './lib/dates.mjs';
import { buildDigest } from './lib/digest.mjs';
import { renderText } from './lib/format.mjs';
import { projectsRoot } from './lib/transcripts.mjs';

const HELP = `Usage: node recap.mjs --from <when> [options]

  --from <when>      Start of the range (required).
  --to <when>        End of the range. Default: now.
  --project <text>   Only chats whose project path contains this text.
  --chat <id>        Only this chat (id prefix from a digest). Repeat or use commas.
  --grep <text>      Only turns and chats that mention this text.
  --detail           Long form: full requests, replies, subagent reports.
  --out <file>       Write the digest to this file instead of printing it.
  --budget <chars>   Target output size. Default 80000, or 120000 with --detail.
  --format <kind>    text (default) or json.
  --no-git           Do not ask git for the commits in each project.
  --root <dir>       Transcript folder. Default: ~/.claude/projects.

Dates are local time. ${WHEN_HELP}`;

const VALUE_FLAGS = new Set(['from', 'to', 'project', 'chat', 'grep', 'budget', 'format', 'root', 'out']);
const SWITCHES = new Set(['detail', 'help', 'no-git']);

function parseArgs(argv) {
  const options = { chats: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const [flag, inline] = argv[i].split(/=(.*)/s);
    if (!flag.startsWith('--')) throw new Error(`Unexpected argument "${argv[i]}".`);
    const name = flag.slice(2);
    if (SWITCHES.has(name)) options[name] = true;
    else if (VALUE_FLAGS.has(name)) {
      const value = inline ?? argv[(i += 1)];
      if (value === undefined || value === '') throw new Error(`--${name} needs a value.`);
      if (name === 'chat') options.chats.push(...value.split(',').map((id) => id.trim()).filter(Boolean));
      else options[name] = value;
    } else throw new Error(`Unknown option "${flag}".`);
  }
  if (options.budget !== undefined) {
    options.budget = Number(options.budget);
    if (!Number.isFinite(options.budget) || options.budget < 2000) throw new Error('--budget must be a number of at least 2000.');
  }
  if (options.format && options.format !== 'text' && options.format !== 'json') throw new Error('--format must be text or json.');
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  const range = resolveRange(options.from, options.to);
  options.root = projectsRoot(options.root);
  options.git = !options['no-git'];
  const digest = buildDigest(collect(options.root, range), range, options);
  const output = options.format === 'json' ? JSON.stringify(digest, null, 1) : renderText(digest);
  if (!options.out) {
    console.log(output);
    return;
  }
  const out = path.resolve(options.out);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, `${output}\n`);
  console.log(`Wrote the digest to ${out} (${output.length} characters, ${output.split('\n').length} lines). Read that file.`);
}

try {
  main();
} catch (error) {
  console.error(`work-recap: ${error.message}`);
  console.error('Run with --help for usage.');
  process.exitCode = 2;
}
