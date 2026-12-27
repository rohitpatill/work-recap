# work-recap

A Claude Code skill that answers "what did I work on?" from the chats already
stored on your machine.

Ask for any period and it reports the work by project and topic, goes deeper on
request, and can write a self-contained HTML page of the recap. Useful before a
standup, sprint review, planning or grooming session, or a weekly report.

```
> what did I work on since last Sunday?

Sun 8 to Fri 13 March · 2 projects, 5 active days, 23 commits

shop
- Coupon support (done): coupons apply at checkout with rounding fixed; 6 commits.
- Checkout tests (in progress): totals covered, tax cases still failing.

api
- Rate limiter (done): per-key limits added and deployed to staging.
```

## Install

Clone into your personal skills folder. Claude Code picks it up in every project.

macOS and Linux:

```bash
git clone https://github.com/rohitpatill/work-recap ~/.claude/skills/work-recap
```

Windows (PowerShell):

```powershell
git clone https://github.com/rohitpatill/work-recap "$env:USERPROFILE\.claude\skills\work-recap"
```

Needs Node 18 or newer. No packages to install. Without Node the skill still
works, more slowly: Claude reads the transcript reference and writes its own
reader.

## Use

Just ask, in a new Claude Code session:

- "What did I work on this week?"
- "Summarise what I did yesterday for standup."
- "What have I done on the shop project since 3 March?"
- "Tell me more about the coupon work."
- "Make me a page of that."

The page is written to the current folder as
`work-recap-<from>-to-<to>.html`. It is yours to keep or delete.

## How it works

1. `scripts/recap.mjs` reads the transcripts under `~/.claude/projects` and
   writes a compact digest of the range: each request you typed, Claude's final
   reply to it, subagents and their reports, and the commits and changed files
   that git itself recorded.
2. Claude groups that into topics and writes the recap.
3. For a page, Claude writes its topics as JSON and `scripts/render.mjs`
   builds the HTML, measuring the header numbers from the transcripts again.

Three rules keep the numbers honest:

- **Messages are dated one by one.** A chat used for a month counts only the
  messages inside your range.
- **Copied history is counted once.** Resuming or forking a chat duplicates
  its records into a new file.
- **Ranges are in your local time**, while transcripts store UTC.

## The script on its own

```bash
node scripts/recap.mjs --from 7d
node scripts/recap.mjs --from last-sunday --project shop
node scripts/recap.mjs --from 2026-03-09 --to 2026-03-13 --grep coupon
node scripts/recap.mjs --from 7d --chat aaaaaaaa --detail --out digest.txt
node scripts/recap.mjs --help
```

## Privacy

Everything runs on your machine. The scripts only read transcripts, never
change them, and make no network requests. The only file written is the HTML
page you ask for.

## Limits

- Sees only chats on this machine and user account. Cloud sessions and other
  computers are not included.
- Claude Code deletes old transcripts after a while (`cleanupPeriodDays`, 30
  days unless changed), so older ranges can be incomplete.
- Active time is an estimate: it adds up gaps shorter than five minutes
  between messages.
- Commits and changed files come from `git log` on every branch, filtered to
  the repository's configured author. Outside a git repository, only what the
  chats show is available.
- Built against Claude Code 2.1.x transcripts. Unknown record types are
  skipped, so newer versions should degrade gently rather than fail.

## Development

```bash
node --test test/*.test.mjs
```

Tests build made-up transcripts in a temporary folder; no real chat data is
used. `references/transcript-format.md` documents the transcript structure.

## License

MIT. See [LICENSE](LICENSE).
