# How Claude Code stores chats

Read this when `scripts/recap.mjs` cannot run, or when a question needs
something the script does not extract. It describes what was observed in real
transcripts from Claude Code 2.1.x. Field names drift between versions, so
treat unknown fields and record types as things to skip, not as errors.

## Contents

1. Folder layout
2. Records in a chat file
3. Telling real requests from everything else
4. Subagents
5. The three rules
6. What signals work
7. Reading efficiently

## 1. Folder layout

```
~/.claude/                          or $CLAUDE_CONFIG_DIR
  projects/
    <project folder>/               the launch directory, every character that is
                                    not a letter or digit replaced by "-"
                                    (D:\Projects\shop becomes D--Projects-shop)
      <chat id>.jsonl               one chat: one JSON record per line, appended
      <chat id>/
        subagents/
          agent-<agent id>.jsonl    one transcript per subagent
          agent-<agent id>.meta.json   agentType, description, model, spawnDepth
        tool-results/               large tool outputs moved out of the chat file
      memory/                       notes, not chats
```

The project folder name is lossy (`D--PUB---Final`). Take the real path from
the `cwd` field of the records. Older versions put subagent transcripts beside
the chats as `<project folder>/agent-<id>.jsonl`; their records carry the
parent chat's `sessionId`.

## 2. Records in a chat file

Every line has a `type`. Conversation records also carry `uuid`, `parentUuid`,
`timestamp` (ISO 8601, UTC), `cwd`, `gitBranch`, `sessionId`, `isSidechain`.

| `type` | Holds | Use |
|---|---|---|
| `user` | A typed request, or tool output, or a harness notice | See section 3 |
| `assistant` | `message.content` blocks: `text`, `thinking`, `tool_use` | Replies and actions |
| `system` | `subtype`: `compact_boundary`, `api_error`, `stop_hook_summary`, ... | Mostly skip |
| `custom-title`, `ai-title` | The chat's title, rewritten often | Take the last one |
| `summary` | Title in older versions | Fallback title |
| `attachment`, `api-request*`, `queue-operation`, `mode`, `last-prompt`, `file-history-*`, `cost-state`, `call-started`, others | Harness bookkeeping, more than half of all lines | Skip |

Bookkeeping records put `"type"` first in the line; conversation records start
with `"parentUuid"`. That makes bookkeeping cheap to skip before parsing.

An assistant message is often written as several records, one content block
each, and a record may be rewritten later under the same `uuid`.

## 3. Telling real requests from everything else

Most `user` records were not typed by the person. A typed request has all of:

- `message.content` is a string, or a list holding `text` or `image` blocks
  and no `tool_result` block;
- `origin.kind` is `"human"` when the field exists (other values:
  `task-notification`, `peer` for a subagent's report, `coordinator`);
- none of `isMeta`, `isCompactSummary`, `isSidechain` is true;
- the text does not start with a harness tag such as `<task-notification>`,
  `<system-reminder>`, `<local-command-stdout>` or `[Request interrupted`.

A slash command appears as `<command-name>/name</command-name>` with optional
`<command-args>`. Commands like `/clear` or `/model` are housekeeping.

A `user` record with `isCompactSummary: true` holds the summary Claude Code
wrote when the context filled up. It is a ready-made account of earlier work in
that chat.

## 4. Subagents

1. The chat has an `assistant` record with a `tool_use` block named `Agent`
   (older: `Task`); its `input` has `description` and `prompt`.
2. The matching `tool_result` record has `toolUseResult.agentId`.
3. That id names `subagents/agent-<agentId>.jsonl`. Every record there has
   `isSidechain: true`, the same `agentId` and the parent's `sessionId`. The
   first record is the task it was given.
4. The agent's final report is the `message` input of its last
   `SubagentHandback` tool call, or else its last `text` block. It returns to
   the parent as a `user` record with `origin.kind: "peer"`.

`meta.json` gives `spawnDepth`; a subagent can launch its own.

## 5. The three rules

Break any of these and the recap is wrong without looking wrong.

1. **Filter by each record's `timestamp`, never by file dates.** A chat can be
   used for months. File modification time is only good for skipping files not
   touched since the range began.
2. **Count each `uuid` once across all files.** Resuming or forking a chat
   copies its earlier records, with their original timestamps, into a new
   file. Sometimes the copies keep the old `sessionId`, sometimes they get the
   new one, and the subagent files are copied too. Read files oldest first so
   the original chat keeps the shared history.
3. **Convert the requested range from local time to UTC before comparing.**
   Late evening work otherwise lands on the wrong day.

## 6. What signals work

- **Intent:** typed requests (section 3).
- **Outcome:** the last assistant `text` block before the next typed request.
- **Files changed:** `tool_use` blocks named `Edit`, `Write`, `MultiEdit`,
  `NotebookEdit`; the path is `input.file_path` or `input.notebook_path`.
- **Commits:** ask git, `git log --since --until` in the project folder. Shell
  commands in a chat (`tool_use` named `Bash` or `PowerShell`,
  `input.command`) miss commits made by scripts or by hand. A failed call has
  `is_error: true` on its `tool_result`. Git's own confirmation line in a
  result, `[main 1a2b3c4] Subject`, is reliable when present.
- **Active time:** sum the gaps between consecutive records that are shorter
  than about five minutes.

## 7. Reading efficiently

Chat files reach hundreds of megabytes and single lines reach several
megabytes (pasted images, large tool output). Stream line by line, skip
bookkeeping before parsing, and never load a whole file into a prompt. Extract
small facts with a script, then reason over those.
