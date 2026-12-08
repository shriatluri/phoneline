import Database from "better-sqlite3";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isatty } from "node:tty";
import { fileURLToPath } from "node:url";
import { agentName } from "./identity.js";
import { HOOK_EVENTS } from "./settings.js";
import { isOn } from "./state.js";
import { defaultDbPath, repoKey, repoRoot } from "./store.js";
import { countUnread, readCursor } from "./unread.js";

// The hook, registered for UserPromptSubmit and PostToolUse. It runs before
// every prompt and after every tool call, in every repo, so it must be fast
// and must never get in the way:
//   - it imports better-sqlite3 and the shared unread predicate, not the MCP SDK
//   - it opens the DB read-only, and only if the file already exists
//   - it prints counts only, never peer text or agent names
//   - it always exits 0 and prints nothing on any error (exit 2 would block the prompt)
//
// Before a prompt it reports anything unread. After a tool call it reports
// only items newer than the last ones it reported, so an agent mid-task hears
// about a peer's change once, not after every tool call.

export interface HookInput {
  hook_event_name?: string;
  tool_name?: string;
}

/**
 * What is unread for `me`: the hint to show, if any, the newest unread seq,
 * and the DB's current seq.
 */
export function unreadState(dbPath: string, me: string, now = Date.now()): { hint?: string; latest: number; seq: number } {
  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  try {
    const seq = (db.prepare("SELECT value FROM meta WHERE key = 'seq'").get() as { value: number }).value;
    const { total, questionsForMe, latest } = countUnread(db, me, readCursor(db, me), now);
    if (total === 0) return { latest: 0, seq };
    const questions =
      questionsForMe > 0 ? ` (${questionsForMe} question${questionsForMe === 1 ? "" : "s"} for you)` : "";
    return { hint: `phoneline: ${total} unread${questions}. Call inbox.`, latest, seq };
  } finally {
    db.close();
  }
}

/** The one-line hint for `me`, or undefined when there is nothing unread. */
export function unreadHint(dbPath: string, me: string, now = Date.now()): string | undefined {
  return unreadState(dbPath, me, now).hint;
}

/** Where the hook remembers the newest seq it reported to `me`. Kept beside the DB, never in it. */
export function notedPath(dbPath: string, me: string): string {
  return join(`${dbPath}-hook`, encodeURIComponent(me));
}

function readNoted(path: string): number {
  try {
    return Number(readFileSync(path, "utf8")) || 0;
  } catch {
    return 0;
  }
}

function writeNoted(path: string, seq: number): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, String(seq));
  } catch {
    // At worst the same items are reported again.
  }
}

/**
 * The context to add for this hook event, or undefined to stay silent. An
 * input without a known event (unparsable stdin, say) stays silent too,
 * rather than guessing which kind of hint fits.
 */
export function hookContext(input: HookInput, dbPath: string, me: string, now = Date.now()): string | undefined {
  const event = input.hook_event_name;
  if (!(HOOK_EVENTS as readonly (string | undefined)[]).includes(event)) return undefined;
  // The agent is talking to phoneline right now; it doesn't need a nudge.
  if (event === "PostToolUse" && input.tool_name?.startsWith("mcp__phoneline__")) return undefined;

  const { hint, latest, seq } = unreadState(dbPath, me, now);
  if (!hint) return undefined;
  const noted = notedPath(dbPath, me);
  // A record ahead of the DB's counter is from a DB that was since recreated.
  const lastReported = readNoted(noted);
  if (event === "PostToolUse" && lastReported <= seq && latest <= lastReported) return undefined;
  writeNoted(noted, latest);
  return hint;
}

// Checking process.stdin.isTTY would put fd 0 into non-blocking mode, and a
// large PostToolUse payload (a big tool_response) then reads as EAGAIN.
// isatty() leaves the descriptor alone, so readFileSync gets all of it.
function readInput(): HookInput {
  if (isatty(0)) return {};
  try {
    return JSON.parse(readFileSync(0, "utf8")) as HookInput;
  } catch {
    return {};
  }
}

export function runHook(input: HookInput = readInput()): void {
  try {
    const root = repoRoot();
    if (!isOn(repoKey(root))) return;
    const context = hookContext(input, defaultDbPath(undefined, root), agentName());
    if (context) {
      const hookEventName = input.hook_event_name;
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext: context } }));
    }
  } catch {
    // No DB yet, a locked file, anything: stay silent and let the prompt through.
  }
}

// Run only when executed as `node dist/hook.js`, not when imported by tests.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runHook();
  process.exitCode = 0;
}
