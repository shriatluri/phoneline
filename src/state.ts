import { existsSync, mkdirSync, readFileSync, renameSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

// Whether phoneline is on: everywhere, or for one repo. `phoneline off` writes
// this file; the hook reads it before every prompt and tool call, and each
// MCP server watches it, hiding its tools while off. No restart either way.

export interface State {
  /** Off everywhere. */
  off?: boolean;
  /** Repo keys (see repoKey) that are off while the rest stay on. */
  offRepos?: string[];
}

/** ~/.phoneline, or PHONELINE_HOME (made absolute). Holds the state file and every repo's DB. */
export function phonelineHome(): string {
  return process.env.PHONELINE_HOME ? resolve(process.env.PHONELINE_HOME) : join(homedir(), ".phoneline");
}

export function statePath(): string {
  return join(phonelineHome(), "state.json");
}

/** A missing or unreadable file means on. Fields of the wrong type are ignored. */
export function readState(path = statePath()): State {
  let parsed: unknown;
  try {
    if (!existsSync(path)) return {};
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return {};
  }
  if (typeof parsed !== "object" || parsed === null) return {};
  const { off, offRepos } = parsed as Record<string, unknown>;
  const state: State = {};
  if (off === true) state.off = true;
  if (Array.isArray(offRepos)) state.offRepos = offRepos.filter((r): r is string => typeof r === "string");
  return state;
}

export function writeState(state: State, path = statePath()): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(tmp, path);
}

export function isOn(key: string, state: State = readState()): boolean {
  return !state.off && !(state.offRepos ?? []).includes(key);
}

/** Turn phoneline on or off, everywhere or for the repo `key`. Returns the new state. */
export function setOn(on: boolean, key?: string, path = statePath()): State {
  const state = readState(path);
  const offRepos = new Set(state.offRepos ?? []);
  let next: State;
  if (key === undefined) {
    // Everywhere: turning on also clears per-repo switches, so "on" means on.
    next = on ? {} : { ...state, off: true };
  } else {
    if (on) offRepos.delete(key);
    else offRepos.add(key);
    next = { ...state, offRepos: [...offRepos].sort() };
    if (next.offRepos?.length === 0) delete next.offRepos;
  }
  writeState(next, path);
  return next;
}

/** Call `listener` whenever the state file changes. Returns an unsubscribe. */
export function watchState(listener: () => void, path = statePath()): () => void {
  watchFile(path, { interval: 1000, persistent: false }, listener);
  return () => unwatchFile(path, listener);
}
