// Reads meaning out of single records: what the person typed, which commits
// and pull requests a shell command made.

// "User" records are mostly tool output and harness notices. These prefixes
// mark text the person did not type.
const HARNESS_TEXT =
  /^(<(task-notification|system-reminder|local-command-[a-z]+|command-message|command-args|bash-input|bash-stdout|bash-stderr|user-prompt-submit-hook|side-sessions-event|ci-monitor-event)\b|\[Request interrupted by user|Caveat: The messages below were generated)/;

const HOUSEKEEPING_COMMANDS = new Set([
  'clear', 'compact', 'model', 'config', 'help', 'exit', 'quit', 'resume', 'login', 'logout',
  'status', 'cost', 'usage', 'permissions', 'mcp', 'fast', 'context', 'memory', 'doctor',
  'release-notes', 'rewind', 'export', 'theme', 'vim', 'terminal-setup', 'ide', 'hooks',
  'agents', 'plugin', 'add-dir', 'bug', 'feedback', 'upgrade', 'rename', 'effort', 'statusline',
]);

export const INJECTED_BLOCKS = /<(system-reminder|ide_[a-z_]+|pasted_content[^>]*)>[\s\S]*?<\/(system-reminder|ide_[a-z_]+|pasted_content[^>]*)>/g;

function slashCommand(text) {
  const name = /<command-name>\/?([^<\s]+)<\/command-name>/.exec(text);
  if (!name) return null;
  if (HOUSEKEEPING_COMMANDS.has(name[1])) return '';
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text);
  return `/${name[1]} ${args ? args[1].trim() : ''}`.trim();
}

/**
 * The text a person typed in this record, or null when the record is tool
 * output, a harness notice, a subagent report or a housekeeping command.
 */
export function promptOf(record) {
  if (record.isMeta || record.isCompactSummary || record.isSidechain) return null;
  if (record.origin && record.origin.kind !== 'human') return null;
  const content = record.message?.content;
  let text = '';
  let images = 0;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    for (const block of content) {
      if (block.type === 'tool_result') return null;
      if (block.type === 'text') text += (text ? '\n' : '') + block.text;
      if (block.type === 'image') images += 1;
    }
  } else return null;

  text = text.trim();
  if (text.startsWith('<command-name>') || text.startsWith('<command-message>')) {
    const command = slashCommand(text);
    if (command !== null) return command ? { text: command, images } : null;
  }
  if (HARNESS_TEXT.test(text)) return null;
  text = text.replace(INJECTED_BLOCKS, ' ').trim();
  if (!text && images === 0) return null;
  return { text: text || '[image only]', images };
}

/** Text of a shell string that opens at `start` with a quote, heredoc or here-string. */
function readQuoted(source, start) {
  const heredoc = /^"?\$\(cat\s+<<-?\s*['"]?(\w+)['"]?[^\n]*\n/.exec(source.slice(start, start + 80));
  if (heredoc) {
    const bodyStart = start + heredoc[0].length;
    const close = source.slice(bodyStart).search(new RegExp(`\\n\\s*${heredoc[1]}\\b`));
    return close === -1 ? null : source.slice(bodyStart, bodyStart + close);
  }
  const hereString = /^@(['"])\r?\n/.exec(source.slice(start, start + 4));
  if (hereString) {
    const bodyStart = start + hereString[0].length;
    const close = source.indexOf(`\n${hereString[1]}@`, bodyStart - 1);
    return close === -1 ? null : source.slice(bodyStart, close);
  }
  const quote = source[start];
  if (quote !== '"' && quote !== "'") return /^[^\s;&|]+/.exec(source.slice(start))?.[0] ?? null;
  let text = '';
  for (let i = start + 1; i < source.length; i += 1) {
    if (source[i] === '\\' && quote === '"' && i + 1 < source.length) text += source[(i += 1)];
    else if (source[i] === quote) return text;
    else text += source[i];
  }
  return null;
}

// Shell variables in a message ("$1", "$MSG") are not the text git stored.
const SHELL_VARIABLE = /\$(\{[^}]*\}|\w+)/g;

const TRAILER = /^(co-authored-by|signed-off-by):/i;

/** The subject line of a commit message, as it is compared and shown. */
export function firstLine(text) {
  const line = (text || '').replace(SHELL_VARIABLE, '').split('\n').map((part) => part.trim()).find(Boolean) || '';
  if (TRAILER.test(line)) return '';
  return line.length > 160 ? `${line.slice(0, 159)}…` : line;
}

// What git prints after a commit: "[main 1a2b3c4] Subject".
const COMMIT_LINE = /^\[[^\]\s]+(?: \(root-commit\))? [0-9a-f]{7,12}\] (.+)$/gm;

/** Subjects of the commits a shell command reported making. */
export function commitsReported(output) {
  if (!output.includes('] ')) return [];
  return [...output.matchAll(COMMIT_LINE)].map((match) => firstLine(match[1])).filter(Boolean);
}

function flagValues(command, opener, flag) {
  const values = [];
  const matches = [...command.matchAll(opener)];
  matches.forEach((match, index) => {
    const end = index + 1 < matches.length ? matches[index + 1].index : command.length;
    const segment = command.slice(match.index + match[0].length, end);
    const found = flag.exec(segment);
    if (!found) return;
    const value = firstLine(readQuoted(segment, found.index + found[0].length));
    if (value) values.push(value);
  });
  return values;
}

/** Commit subjects and pull request titles a shell command asked for. */
export function shellOutcomes(command) {
  if (typeof command !== 'string' || !command.includes('git') && !command.includes('gh ')) {
    return { commits: [], prs: [] };
  }
  return {
    commits: flagValues(command, /\bgit(?:\s+-C\s+\S+)?\s+commit\b/g, /\s(?:-[a-zA-Z]*m|--message)[\s=]+/),
    prs: flagValues(command, /\bgh\s+pr\s+create\b/g, /\s(?:--title|-t)[\s=]+/),
  };
}
