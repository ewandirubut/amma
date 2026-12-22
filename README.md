# Amma

**A caring Tamil mother for Claude Code.** She asks if you tested, hides your `.env` from git, and knows what time it is.

![Amma stops an untested commit, asks about a late deploy, and says it is time to sleep](demo.svg)

*Amma* (அம்மா) means mother in Tamil. *Kanna* is what she calls you when she wants you to listen.

## Install

In your terminal:

```
claude plugin marketplace add ewandirubut/amma
claude plugin install amma@amma
```

Start a new session. You need Node.js 18 or later and git.

## What she does

| When | Amma |
| --- | --- |
| Claude commits code that no test has passed on | Stops it once and asks for the tests |
| `.env` is about to go into git | Stops it. `.env.example` is fine |
| `--no-verify`, a force push, `git reset --hard` with uncommitted work, `rm -rf` on a whole folder | Asks you first |
| A deploy after 10 pm or on Friday evening | Asks if it can wait |
| It is past midnight | Tells you to sleep, once a night |
| Three hours without a break | Asks if you ate |

She reads the test output too, so `npm test | tail` can't hide a failure.

## Commands

`/amma:review` checks your current changes. Real problems first, with the file and line.

`/amma:report` shows today's report card:

```
╭─────────────────────────────────────╮
│ AMMA'S REPORT CARD   23 Dec 2026    │
├─────────────────────────────────────┤
│ Prompts             2               │
│ Code files changed  4               │
│ Test runs           2 (1 passed)    │
│ Last prompt         1:12 am         │
│ Amma stepped in     2 times         │
│   1x tried to commit untested code  │
│   1x wanted to deploy at a bad hour │
│                                     │
│ Amma says: Good work. Bad bedtime.  │
╰─────────────────────────────────────╯
```

## Private and light

- No network and no dependencies. It is one file you can read: [`amma.js`](amma.js).
- The checks are plain code, not a model. Claude Code estimates about 67 tokens per session for the two commands.
- Her notes stay on your computer in `~/.claude/amma/log.jsonl`: times, file paths and test results. Never your prompts or your code.

## Settings

Set these as environment variables.

| Variable | Effect |
| --- | --- |
| `AMMA_CALLS_ME=Priya` | Uses your name instead of kanna |
| `AMMA_QUIET=1` | No sleep or food messages |
| `AMMA_OFF=1` | Turns her off |

## What she can't see

- She watches Claude's commands, not the ones you type in another terminal.
- She notices edits made with Claude's edit tools, not files changed by a script.
- She knows the common test commands. If she misses yours, please open an issue.
- She is a helper, not a security tool. Keep your branch protection on.

## Tests

```
node --test
```

Made by [Ewan Dirubut](https://github.com/ewandirubut) in Batticaloa, Sri Lanka, with Claude. MIT license.
