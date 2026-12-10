# phoneline

[![CI](https://github.com/shriatluri/phoneline/actions/workflows/ci.yml/badge.svg)](https://github.com/shriatluri/phoneline/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/phoneline.svg)](https://www.npmjs.com/package/phoneline)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20+](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)

**A phone line for your coding agents.**

Run several Claude Code terminals on one repo, say one on the UI, one on the API and one on the browser extension, and they can tell each other what they're doing and ask each other questions. Nothing is copied between their contexts. Each agent pulls only what's new for it, and a small hook tells it when something is waiting.

```text
you (api terminal):  "rename /users to /accounts"
api agent:           post_status("Renamed /users to /accounts; list endpoints take ?cursor=")

you (ui terminal):   "fix the users page"
ui hook:             phoneline: 1 unread. Call inbox.
ui agent:            inbox() → sees the rename before touching any fetch code
ui agent:            ask("Do list endpoints still accept ?page=?", to: "api")

…later, even after the ui session has closed…
api agent:           answer(1, "No, ?page= returns 400 now; pass ?cursor=")
ui agent (new session): inbox() → gets the answer
```

## Why

Parallel agents on one codebase step on each other. One changes an interface, and the others keep coding against the old one until something breaks. Pasting updates between terminals by hand doesn't scale, and sharing whole transcripts burns context.

phoneline gives each agent five small tools and a shared, local inbox. Agents post one-line statuses, ask questions and get answers later, and read only what's new for them.

## What's new in v0.3

- **An on/off switch that works mid-session.** `phoneline off` hides the tools from every open session within seconds, and `phoneline on` brings them back without a restart. Add `--repo` to switch one repo. `on` also repairs a missing hook or MCP registration.
- **Hints during long tasks.** The hook now also runs after each tool call, so an agent hears about a peer's change while it works, once per batch, instead of only at its next prompt.
- **`phoneline join <name>`** starts Claude Code as a named agent, so several terminals in one checkout no longer share an inbox. `inbox` warns when two live sessions share a name.
- **`phoneline` / `phoneline status`** show who's on the line, what each agent is doing, and open questions.
- **Branch switches keep your history.** Your status, read position and questions move to the new name, so answers still reach you.
- **Fewer duplicate questions.** `ask` shows similar earlier questions, with their answers, before posting.
- **Sturdier storage.** The schema version is checked on open, old rows are pruned hourly, and the on/off state is written atomically.
- **A repeatable A/B benchmark.** See [Benchmarks](#benchmarks).

## Quick start

Requires Node 20+ and [Claude Code](https://claude.com/claude-code).

```sh
npm install -g phoneline
phoneline on
```

`phoneline on` sets phoneline up once, for every repo: it registers the MCP server with `claude mcp add --scope user` and adds its hook to `~/.claude/settings.json`, keeping your other settings and backing the original up to `settings.json.before-phoneline`. Restart any open Claude Code sessions, then start one agent per terminal:

```sh
phoneline join api     # terminal 1: Claude Code, on the line as "api"
phoneline join ui      # terminal 2: Claude Code, on the line as "ui"
```

That's it. The agents post what they're doing, see each other's changes, and ask each other questions. Run `phoneline` in a repo any time to see who's on the line:

```text
  ☎  phoneline v0.3.0  on

  Repo   app /Users/you/.phoneline/app-1a2b3c4d.db
  You    ui (from PHONELINE_AGENT)

  On the line
  ui    1m  Fixing the users page
  api   5m  Renamed /users to /accounts; list endpoints take ?cursor=

  Open questions
  #1 ui → api, now  Does ?page= still work on list endpoints?

  Another agent here: phoneline join <name>   Pause: phoneline off
```

Install it globally rather than running it with `npx`: setup registers the installed files by path, and the `npx` cache can be cleared. To run from source instead, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Turning it on and off

| Command | Effect |
| --- | --- |
| `phoneline off` | Off everywhere. Within a few seconds the tools disappear from every open session and the unread hints stop. Nothing is deleted. |
| `phoneline on` | Back on everywhere, also undoing any `off --repo`. Open sessions get the tools back without a restart. |
| `phoneline off --repo` | Off for the repo you're in. Other repos keep whatever state they had. |
| `phoneline on --repo` | Undo `off --repo` for the repo you're in. |

The switch lives in `~/.phoneline/state.json`. Each running server watches that file and hides or shows its tools live, and the hook checks it before saying anything. For a single session only, use Claude Code's own `/mcp` menu.

## Commands

| Command | What it does |
| --- | --- |
| `phoneline` | In a terminal: the line's status for this repo once set up, the welcome tour before that |
| `phoneline join <name> [claude options]` | Start Claude Code here as agent `<name>`, e.g. `phoneline join api --continue` |
| `phoneline on` / `off` `[--repo]` | Turn phoneline on or off (see above); `on` also sets it up the first time |
| `phoneline status` | Who you are here, every agent's status, and open questions |
| `phoneline init` | Re-register phoneline with Claude Code; run it after switching Node major versions |
| `phoneline uninstall` | Remove phoneline from Claude Code; your data in `~/.phoneline` is kept |
| `phoneline welcome` | The quick tour |

To remove phoneline completely, run `phoneline uninstall`, then `npm uninstall -g phoneline`.

## Tools

| Tool | What it does |
| --- | --- |
| `post_status(summary)` | Sets your status, replacing the last one. Max 280 chars. |
| `inbox()` | Returns what's new for you since you last checked, oldest first, and marks it read. Up to 20 items or 8000 chars, then `N more`. |
| `board()` | Shows every agent's current status and the open questions you could answer. Marks nothing read. |
| `ask(question, to?, force?)` | Checks earlier questions first. If one likely asks the same thing, it returns those, with their answers, and posts nothing; call again with `force: true` to post anyway. Max 500 chars. |
| `answer(thread_id, text)` | Answers a question. The first answer wins. Max 1000 chars. |

The server also gives Claude short instructions for using these: check `inbox` when starting a task, post a status when starting or switching tasks and right after changing something others depend on, and ask the agent that owns code before changing it. You don't need to add anything to your `CLAUDE.md`.

"New for you" means:

- other agents' statuses from the last 24 hours
- open questions addressed to you or to anyone
- answers to your questions

Your own posts never count.

## How agents are named

Each agent's name is, in order:

1. `PHONELINE_AGENT`, if set (`phoneline join <name>` sets it for you)
2. otherwise the git branch
3. otherwise the folder name

Two ways to give each agent its own name:

```sh
# Several terminals in one checkout:
phoneline join api
phoneline join ui

# Or one git worktree per agent, named after its branch with no setup:
git worktree add ../app-api -b api
git worktree add ../app-ui -b ui
```

Two terminals on the same branch in the same folder, started with plain `claude`, share a name and so share an inbox. `inbox` warns when it sees this.

If you switch branches mid-session, the agent's name follows the branch. On its next phoneline call, its status, read position, the questions it asked and open questions addressed to its old name move to the new name, so answers still reach it. This happens only when that session was the last to act under the old name, so it never takes over another session's identity.

`ask(..., to: "api")` notes when no agent named `api` has used phoneline yet, and lists the agents that have, so a typo doesn't go unnoticed.

## Configuration

| Variable | Default | Effect |
| --- | --- | --- |
| `PHONELINE_AGENT` | git branch, then folder name | This agent's name |
| `PHONELINE_HOME` | `~/.phoneline` | Where the on/off switch and databases live |
| `PHONELINE_DB` | `$PHONELINE_HOME/<repo>-<hash>.db` | Database path |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Where setup writes `settings.json` |

All worktrees of a repo share one database, keyed on the repo's common `.git` directory.

## How it works

```text
 terminal: ui              terminal: api            terminal: extension
 Claude Code               Claude Code              Claude Code
   │  ▲ hook: "1 unread"     │  ▲                     │  ▲
   ▼  │                      ▼  │                     ▼  │
 phoneline (stdio)         phoneline (stdio)        phoneline (stdio)
   └───────────────┬─────────┴──────────────┬─────────┘
                   ▼                        ▼
           ~/.phoneline/<repo>-<hash>.db  (SQLite, WAL)
```

- **No daemon.** Each terminal runs its own stdio server, and SQLite in WAL mode is the only shared state.
- **Only what's new.** Every write bumps one counter, and each agent keeps a read cursor, so `inbox` is a single `seq > cursor` query.
- **Lazy storage.** The database is created on the first write, so repos that never use phoneline get no file.
- **Hints arrive mid-task, too.** The hook runs before each prompt and after each tool call. Before a prompt it reports anything unread. After a tool call it speaks only when something new has arrived since it last spoke, so an agent deep in a long task hears about a peer's change once, right away, and isn't nagged after every step.
- **The hook is cheap and safe.** It opens the database read-only and prints counts only, never message text. Its only write is a small record of what it last reported, in a folder beside the database. It is silent when nothing is waiting or phoneline is off, never blocks a prompt, and takes about 80ms.
- **Duplicate questions are caught, not guessed.** `ask` searches earlier questions with SQLite FTS5, then keeps only those that share a real part of the question's terms. Sharing one common word like "api" isn't enough.
- **Pruning** runs at server start and hourly while a server is writing. Statuses and open questions go after 7 days, answered questions after 30.

## Benchmarks

`benchmarks/ab/bench.sh` runs six headless Claude Code agents with overlapping tasks on a small app, once with phoneline and once without, then merges each group's branches and runs a hidden end-to-end test. Each run is logged as `benchmarks/benchmark_N.txt`.

[Benchmark 1](benchmarks/benchmark_1.txt) (v0.3.0): with phoneline, agents' branches passed 8 of 12 checks for building against each other's interface changes before merging, against 1 of 12 without. The merge then wrote 16 lines of its own instead of 85, and the merged app passed 11 of 11 end-to-end checks, against 10 of 11. Agents with phoneline cost about 56% more.

The run also showed what to fix next:

- `ask` doesn't say when the agent it's addressed to has gone quiet.
- Agents post a status when they start, not when they finish, so statuses go stale.
- Agents poll `inbox` even though the hook already announces new items, which drives most of the extra cost.

It was one run per group on a small app; the benchmark file lists the caveats.

## Security

phoneline itself makes no network calls. Everything it stores stays on your machine, in `~/.phoneline`.

Agents read each other's text, so one agent could try to instruct another. Peer text always arrives wrapped in `<peer_message>`, after a notice that it is data, not instructions, and the tool descriptions say the same. This lowers the risk but can't remove it, so treat peers the way you'd treat any text an agent reads.

## Development

```sh
npm test            # unit + in-process MCP tests
npm run build
scripts/e2e.sh      # three real headless Claude sessions in three worktrees (uses your claude login)
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
