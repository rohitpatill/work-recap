# Report format for the HTML page

`scripts/render.mjs` turns this JSON into the page. You write the judgement;
the script adds the numbers (projects, chats, requests, active days, active
time, commits, requests per day) by measuring the transcripts again.

Everything you write here is shown as text. Nothing is looked up or checked
against the transcripts, so names, commits and files are labels: they do not
have to match the digest character for character, but they must be true.

## Fields

| Field | Required | Meaning |
|---|---|---|
| `from` | yes | Start of the range as a calendar date (`2026-03-09`), copied from the digest's Range line. Not a relative word like `7d`, which would mean a different day if the page were rendered later. |
| `to` | yes | End of the range as a calendar date, also from the Range line. The whole of that day is included. Give it even when the person said "until now": today's date covers it. |
| `project` | no | The same text you passed to `--project`, if the recap was limited to one project. Keeps the header numbers in step with it. |
| `headline` | no | One or two sentences on the period as a whole. |
| `projects` | yes | List of projects, biggest first. |

Each project:

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | Short name, usually the digest's (`shop`). You may add a section that is not a folder, such as `Other work`, for chats that were about something unrelated to the folder they were opened in. The header's project count still counts folders. |
| `path` | no | Folder path from the digest. |
| `summary` | no | One or two sentences on what happened in this project. |
| `topics` | yes | List of topics, most significant first. |

Each topic is one row on the page. Its title, status, date and summary are
always visible; the rest appears when the row is opened.

| Field | Required | Meaning |
|---|---|---|
| `title` | yes | A piece of work a teammate would recognise. Not a chat title. |
| `status` | yes | `done`, `in-progress`, `explored`, `blocked` or `dropped`. |
| `summary` | yes | One or two sentences: the outcome and where it stands. |
| `when` | no | Short date text, such as `Tue 10 Mar` or `9 to 11 Mar`. |
| `details` | no | Bullets of what was done, in the order it happened. |
| `open` | no | Bullets of what is left or undecided. |
| `commits` | no | Subjects of the commits that best show this topic, from the digest's git log. A selection is fine; a topic with forty commits needs five or six. |
| `files` | no | The files that matter most for this topic, from the git file list where there is one. A handful, not all. Leave it out if you cannot tell which files belong to the topic. |
| `chats` | no | Source chats as `{ "id": "aaaaaaaa", "title": "Checkout rewrite" }`. |

Choosing a status:

- `done`: finished. A commit, or a final reply saying so, supports it. Also
  for finished work that is not code, such as a document that was written.
- `in-progress`: real changes were made and more is clearly left. Also for
  something drafted or proposed that the person has not yet accepted or sent.
- `explored`: research, discussion or planning that produced no lasting change.
- `blocked`: stopped on something outside the work itself.
- `dropped`: built or begun, then deliberately abandoned or reverted.

Text may use `backticks` for names of files, commands and identifiers. All
other characters are shown as typed, so do not use HTML or markdown.

## Example

```json
{
  "from": "2026-03-09",
  "to": "2026-03-13",
  "headline": "Mostly the checkout rewrite in shop, plus a rate limiter for the API.",
  "projects": [
    {
      "name": "shop",
      "path": "C:\\work\\shop",
      "summary": "Coupons shipped; the test suite for totals is half done.",
      "topics": [
        {
          "title": "Coupon support at checkout",
          "status": "done",
          "when": "9 to 10 Mar",
          "summary": "Coupons apply to the cart total, with the rounding error on percentage coupons fixed.",
          "details": [
            "Added coupon parsing and validation in `src/cart.js`.",
            "Fixed totals being off by one cent for percentage coupons."
          ],
          "commits": ["Add coupons", "Fix coupon rounding"],
          "files": ["src/cart.js", "src/coupons.js"],
          "chats": [{ "id": "aaaaaaaa", "title": "Checkout rewrite" }]
        },
        {
          "title": "Tests for cart totals",
          "status": "in-progress",
          "when": "Wed 11 Mar",
          "summary": "Totals are covered for three cases; tax cases still fail.",
          "open": ["Two tax tests fail for mixed-rate carts."],
          "files": ["test/totals.test.js"],
          "chats": [{ "id": "aaaaaaaa", "title": "Checkout rewrite" }]
        }
      ]
    }
  ]
}
```

Every claim on the page should be traceable to the digest. Leave a field out
rather than guess its contents.
