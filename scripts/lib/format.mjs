// Prints a digest as plain text for a model to read.

import { fmtDuration } from './dates.mjs';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const about = (ms) => `about ${fmtDuration(ms)} active`;

function headerLines(digest) {
  const { range, totals, source, filters } = digest;
  const lines = [
    'WORK DIGEST',
    `Range: ${range.fromLabel} to ${range.toLabel} (local time, ${range.timezone})`,
    `Found: ${plural(totals.chats, 'chat')} in ${plural(totals.projects, 'project')}, ${plural(totals.prompts, 'request')}, ` +
      `${plural(totals.activeDays, 'active day')}, ${about(totals.activeMs)}, ${plural(totals.commits, 'commit')}, ` +
      `${plural(totals.filesEdited, 'file')} edited with edit tools, ${plural(totals.subagents, 'subagent')}.`,
    `Source: ${source.root} (${plural(source.chatsOnDisk, 'chat')} on disk, ${source.chatsRead} changed since the range start).`,
  ];
  const active = [
    filters.project && `project contains "${filters.project}"`,
    filters.chats.length && `chat ${filters.chats.join(', ')}`,
    filters.grep && `text contains "${filters.grep}"`,
  ].filter(Boolean);
  if (active.length) lines.push(`Filters: ${active.join('; ')}. Totals above cover the matching chats only.`);
  if (filters.chats.length || filters.grep) lines.push('Under this filter the commit count is what these chats made, not the whole project. Rerun without the filter for the full git log.');
  if (filters.grep) lines.push('Request counts and requests per day still cover each matching chat as a whole; only the turns listed mention the text.');
  if (digest.days.length) {
    lines.push(`Requests per day: ${digest.days.map((day) => `${day.weekday} ${day.date.slice(5)} ${day.prompts}`).join(' | ')}`);
  }
  return lines;
}

function agentLines(chat, detail) {
  if (!chat.agentsTotal) return [];
  const shown = chat.agents.length < chat.agentsTotal ? ` (${chat.agents.length} shown, spread across the range)` : '';
  const lines = [`   Subagents: ${chat.agentsTotal}${shown}`];
  for (const agent of chat.agents) {
    lines.push(`     - [${agent.type}] ${agent.description}${agent.filesEdited ? `, edited ${plural(agent.filesEdited, 'file')}` : ''}`);
    if (detail && agent.task) lines.push(`       TASK: ${agent.task}`);
    if (agent.report) lines.push(`       REPORT: ${agent.report}`);
  }
  return lines;
}

function turnLines(chat) {
  if (!chat.turns.length) return [];
  const partial = chat.turns.length < chat.turnsTotal;
  const lines = [partial ? `   Turns (${chat.turns.length} of ${chat.turnsTotal}, evenly sampled):` : `   Turns (${chat.turnsTotal}):`];
  for (const turn of chat.turns) {
    const asked = turn.asked ?? '(no request text found)';
    const label = turn.continued ? 'CONTINUING' : 'ASKED';
    lines.push(`     [${turn.at}] ${label}: ${asked}${turn.images ? ` [+${plural(turn.images, 'image')}]` : ''}`);
    lines.push(`       DONE: ${turn.done ?? `(no reply text, ${plural(turn.toolCalls, 'tool call')})`}`);
  }
  return lines;
}

function chatLines(chat, detail) {
  const lines = [
    `-- CHAT ${chat.id}  "${chat.title}"`,
    `   When: ${chat.first} to ${chat.last}, on ${plural(chat.days.length, 'day')}, ${about(chat.activeMs)}. ` +
      `${plural(chat.prompts, 'request')}, ${plural(chat.toolCalls, 'tool call')}.` +
      (chat.branches.length ? ` Branch: ${chat.branches.join(', ')}${chat.branchesTotal > chat.branches.length ? ` and ${chat.branchesTotal - chat.branches.length} more` : ''}.` : ''),
  ];
  if (chat.began) lines.push(`   This chat began on ${chat.began}, before the range. Only messages inside the range are counted.`);
  if (chat.filesTotal) {
    const count = chat.files.length < chat.filesTotal ? `${chat.files.length} of ${chat.filesTotal}, most edited first` : `${chat.filesTotal}`;
    lines.push(`   Files edited with edit tools (${count}): ${chat.files.map((file) => `${file.path}${file.edits > 1 ? ` x${file.edits}` : ''}`).join(', ')}`);
  }
  if (chat.commits.length) lines.push(`   Commits made in this chat (${chat.commits.length}): ${chat.commits.map((subject) => `"${subject}"`).join('; ')}`);
  if (chat.prs.length) lines.push(`   Pull requests opened: ${chat.prs.map((title) => `"${title}"`).join('; ')}`);
  if (chat.skills.length) lines.push(`   Skills used: ${chat.skills.join(', ')}`);
  lines.push(...agentLines(chat, detail));
  if (chat.compactions) lines.push(`   Context was compacted ${plural(chat.compactions, 'time')} in the range.`);
  chat.compactionNotes.forEach((note) => lines.push(`   COMPACTION SUMMARY: ${note}`));
  lines.push(...turnLines(chat));
  return lines;
}

function gitLines(project) {
  if (!project.gitShown) return [];
  if (!project.repos.length) {
    return ['   Git log: no repository found for this project. Commits come only from commands seen in chats and may be incomplete.'];
  }
  return project.repos.flatMap(({ path, total, commits, byAuthor, files, filesTotal }) => {
    if (!total) return [`   Git log of ${path}: no commits in this range.`];
    const who = byAuthor ? "by this repository's configured author" : 'by anyone';
    const shown = commits.length < total ? `, latest ${commits.length} shown` : '';
    const fileCount = files.length < filesTotal ? `${files.length} of ${filesTotal}, most touched first` : `${filesTotal}`;
    return [
      `   Git log of ${path}, the true record of commits in this range (${total} ${who}, all branches${shown}):`,
      ...commits.map((commit) => `     ${commit.date} ${commit.hash} ${commit.subject}`),
      `   Files changed by those commits (${fileCount}): ${files.map((file) => `${file.path}${file.commits > 1 ? ` x${file.commits}` : ''}`).join(', ')}`,
    ];
  });
}

function emptyLines(digest) {
  const latest = digest.source.latestActivity;
  return [
    '',
    'No Claude Code activity matched.',
    latest ? `The most recent chat on this machine was last changed on ${latest}.` : 'No chats were found under the source folder.',
    'Check the date range, any filters, and that this is the machine and user account where the work happened.',
  ];
}

export function renderText(digest) {
  const lines = headerLines(digest);
  if (!digest.projects.length) return [...lines, ...emptyLines(digest)].join('\n');
  for (const project of digest.projects) {
    lines.push('', `== PROJECT ${project.name}  (${project.path})  ${plural(project.chats.length, 'chat')}, ${plural(project.prompts, 'request')}, ${about(project.activeMs)}`);
    lines.push(...gitLines(project));
    for (const chat of project.chats) lines.push(...chatLines(chat, digest.filters.detail));
  }
  if (!digest.filters.detail) {
    lines.push('', 'Text above is shortened. For one chat at length, rerun with --chat <id> --detail. To follow one subject across chats, add --grep <text>.');
  }
  return lines.join('\n');
}
