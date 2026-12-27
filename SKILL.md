---
name: work-recap
description: Reconstructs what a person actually worked on with Claude Code in a time range, from the chat transcripts stored on their machine, and reports it by project and topic. Use this whenever someone asks what they worked on, did, shipped, finished or touched over a period ("what did I do since last Sunday", "summarise my week", "what was I working on yesterday", "what have I done this sprint"), whenever they need material for a standup, sprint review, sprint planning, grooming, retro, status update, weekly report, timesheet or self-review, and whenever they have forgotten their own recent work or want to find the chat where something happened. Use it even if they never mention Claude Code, chats or transcripts, because the transcripts are the only reliable record of that work. Can also produce a self-contained HTML page of the recap.
---

# Work recap

People forget what they did. Claude Code keeps every chat on disk, so the record
exists, but it is hundreds of megabytes of JSON that no one can read. This skill
turns that record into a short, honest account of the work done in a time range.

A bundled script does the reading. It exists because three things are easy to
get wrong by hand, and each one silently produces a wrong recap:

- A chat can be used for weeks, so work is dated by each message, never by when
  the chat was created.
- Resumed and forked chats copy their history into new files, so the same work
  appears two or three times unless it is counted once.
- Transcripts store UTC, while "last Sunday" means the person's local time.

Trust the script for facts: what was asked and when, what Claude answered, and
what git recorded. Your job is the part a script cannot do: seeing which
requests belong to the same piece of work, and saying plainly what came of it.

## 1. Settle the time range

If the request names a period, use it. If it names none ("what have I been
working on?"), ask one short question and suggest a default such as the last 7
days. Do not guess silently: a recap of the wrong week is worse than a question.

Pass the person's words to the script instead of working out calendar dates
yourself. The script knows today's date and weekday, and prints the range it
resolved so you can check it.

| The person says | `--from` | `--to` |
|---|---|---|
| today | `today` | (omit) |
| yesterday | `yesterday` | `yesterday` |
| since last Sunday | `last-sunday` | (omit) |
| since Monday, this week | `monday` or `week` | (omit) |
| the last 7 days, the past week | `7d` | (omit) |
| this month | `month` | (omit) |
| 3 to 9 March | `2026-03-03` | `2026-03-09` |
| this morning | `2026-03-11T06:00` | `2026-03-11T12:00` |

A weekday name means its most recent occurrence, today included. `last-<weekday>`
never means today. A date given as `--to` includes that whole day. Leaving out
`--to` means "until now". "Last week" has two readings (the previous calendar
week, or the past seven days), so say which one you used.

## 2. Run the extractor

`scripts/` sits next to this file. Have it write the digest to a file, then
read the file. The digest is about 80,000 characters, more than a command's
output can show, so printing it to the terminal gets it cut off.

```
node "<this skill's folder>/scripts/recap.mjs" --from <when> [--to <when>] --out "<temp folder>/work-digest.txt"
```

Use the system temp folder or the session scratchpad for the file, not the
person's project. Read the whole file before writing anything; if your file
reader pages, read every page.

The script only reads transcripts. It needs Node 18 or newer and nothing else.
If `node` is not installed, do not give up: read
`references/transcript-format.md`, which describes the files and the three
rules above, and write a small reader in whatever the machine has (Python,
PowerShell). Tell the person the recap took the slow path.

How to read the digest:

- **Range.** Confirm it is the period the person meant before going on.
- **Found.** Totals for the range. "Active" time adds up gaps shorter than five
  minutes between messages, so it is an estimate; always say "about". It also
  moves by a minute between runs when the range ends now.
- **PROJECT.** One per folder Claude Code was started in. That is where the
  chat was opened, not always what it was about: a chat opened in one project
  can be about something unrelated. Name topics by their content.
- **Git log.** Taken from git itself, so it is the true list of commits in the
  range: every branch, including commits made by hand, including branches
  later abandoned. "Files changed by those commits" is the true list of
  changed files. If it says no repository was found, commits and files are
  only what the chats show and may be incomplete; say so if they matter.
- **CHAT.** One conversation, with an 8-character id you can pass back to the
  script. "This chat began on ..." marks a long-lived chat: only the messages
  inside the range are shown and counted.
- **Files edited with edit tools.** Only edits made through Claude's file
  tools. Changes made by shell commands or scripts are missing, so this list
  often understates the work. For code, prefer the git file list.
- **Commits made in this chat.** Git's commits whose message appears in one of
  this chat's shell commands. Use it to tie a commit to a chat. A commit whose
  message was built inside a script file can be missing, so the git log is
  the count.
- **ASKED / DONE.** One request the person typed, and Claude's last reply before
  their next request. This pair is the core evidence of what happened.
  `CONTINUING` means the work shown answers a request typed before the range
  or copied from a parent chat.
- **Subagents.** Background agents the chat launched, with their own reports.
  When there are many, a spread of them is shown.
- **Skills used, Branch, Context was compacted.** Background facts. Compaction
  means the chat was long enough that Claude Code summarised its earlier part.

Text is shortened to fit: nearly every DONE line ends in "…". That is fine for
seeing what a turn was about. It is not enough to state a specific fact. Before
a number, a status ("live", "merged", "agreed") or a final outcome goes into
the recap, check that the evidence for it is actually on the page:

- If the reply was cut before the fact you want to quote, look deeper (step 4).
- If the Turns line says `(12 of 80, evenly sampled)`, you are seeing a spread
  of that chat and the turn with the final result may be hidden. Look deeper
  before saying how that work ended.
- A reply in which Claude proposes something is not the person agreeing to it.
  Call it "drafted" or "proposed" unless a later request shows they accepted.

Facts that come from the git log (commit counts, dates, subjects, files) need
no second look. This check is the main defence against stating something
false, so do not skip it for the claims that matter.

If the digest says nothing matched, pass on what it reports (it names the most
recent activity on the machine) and check the obvious causes with the person:
wrong dates, or work done on another computer or account.

## 3. Give the recap in chat

Write for someone who will read this aloud in a standup or paste it into a
status update. Aim for one screen.

- Start with one line: the range and the size of it (projects, days, commits).
- Group by **project**, then by **topic**. A topic is a piece of work a
  teammate would recognise ("Voice questions in the claims app"), not a chat.
  One topic often spans several chats, and one long chat often holds several
  topics, so do not map chats to bullets one to one.
- Group by what the work was about, not where the chat was opened. Chats that
  were opened in one project's folder but concern something else go under
  their own heading, or under "Other work". The measured counts (for example
  "4 projects") still count folders; that small mismatch is fine.
- One or two lines per topic: what was done and where it stands. Lead with the
  outcome, not the activity ("Added coupon support, committed" rather than
  "Discussed coupons").
- Put the biggest work first. Fold tiny one-off chats into a short "Also"
  line, or leave them out.
- Close with anything clearly left unfinished, if there is any.

Keep it true to the evidence. Say "explored" or "started" when the digest shows
discussion without commits or a clear result, and "shipped" or "committed" only
when a commit or a clear final reply supports it. Work that was built and then
abandoned is worth one honest line. Do not invent ticket numbers, percentages
or durations.

Transcripts can contain passwords, keys and private messages. Never copy
secrets into a recap, and keep to what describes the work.

Shape:

```
**Mon 9 to Fri 13 March** · 2 projects, 5 active days, 23 commits

**shop**
- **Coupon support (done):** coupons apply at checkout with rounding fixed; 6 commits.
- **Checkout tests (in progress):** totals covered, tax cases still failing.

**api**
- **Rate limiter (done):** per-key limits added and deployed to staging.

Also: a short look at upgrading the build tool, no changes made.
```

Then offer the two next steps in one line: going deeper on any topic, or a
visual HTML page of the recap.

## 4. Go deeper when asked

When the person asks about one topic, or you need to confirm something, rerun
the script narrowed to it instead of answering from the shortened digest. Keep
the same `--from` and `--to`, and write to a file with `--out` as before.

- `--chat <id> --detail` shows one chat at length: requests and replies up to
  about 3,000 characters each, every file, subagent tasks and reports, and the
  summaries Claude Code wrote when it compacted the conversation. Repeat
  `--chat` or separate ids with commas for several. Expect about 100,000
  characters for a long chat; read all of it.
- `--grep <text>` keeps only the turns, in any chat, whose request or reply
  mentions the text (case is ignored). Use it to follow one subject across
  chats ("--grep coupon"), or to find the turn that holds a final number. It
  is the right tool for a very long chat, where `--detail` may still be
  sampled: check the Turns line.
- `--project <text>` limits to one project. Narrower dates limit to one day.
- `--budget <characters>` raises or lowers the output size when a view is
  still sampled or is larger than you need.

These options combine. Under `--chat` or `--grep` the git log is left out and
the commit count covers only those chats, so it can be smaller than the
project's count. Quote the project's count from the unfiltered digest, and say
"in this chat" when you mean the narrower one.

A detailed view shows far more of what the person typed, including the
summaries Claude Code wrote of earlier conversation. Those can hold personal
details that have nothing to do with the question. Take only what answers it.

If a detail the person wants is not in the transcript at all, say that rather
than filling it in.

## 5. Build the HTML page when wanted

Only do this when the person asks for a page, a visual or a file, or accepts
your offer. It is a single self-contained file with a header of measured
numbers, a requests-per-day strip, and each project's topics as rows that open
to show details, open items, commits, files and source chats.

1. Write a report as JSON. `references/report-format.md` has the fields and an
   example; read it first. The report holds your judgement (topics, statuses,
   summaries). It holds no counts: the renderer measures those again from the
   transcripts, so the page header cannot disagree with them.
2. Save the report to a temporary file (the system temp folder, or the session
   scratchpad if there is one).
3. Run this from the folder the person is working in:

   ```
   node "<this skill's folder>/scripts/render.mjs" --report <report.json> --cleanup
   ```

   It writes `work-recap-<from>-to-<to>.html` into the current folder and
   deletes the temporary report. If it lists problems with the report, fix them
   and run it again.
4. Tell the person the full path of the file, that it was written into the
   current folder, and that they can open it in any browser and keep or delete
   it as they like. It is their file and may sit inside a git repository, so do
   not commit it.

## What this cannot see

Say so when it matters, instead of presenting a partial picture as complete:

- Only chats on this machine, under this user account. Work done on another
  computer, in a cloud session, or by hand outside Claude Code is not here
  (commits made by hand do appear, through git).
- Claude Code deletes old transcripts after a while (`cleanupPeriodDays` in its
  settings, 30 days unless changed). A range that reaches further back than
  the oldest transcript is incomplete.
- A different transcript folder can be read with `--root <dir>`; the default is
  `~/.claude/projects`, or `$CLAUDE_CONFIG_DIR/projects` when that is set.

The scripts never modify transcripts and send nothing anywhere.
