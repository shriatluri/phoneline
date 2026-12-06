import { execFileSync } from "node:child_process";
import { basename } from "node:path";
import { projectDir } from "./store.js";

const MAX_NAME = 64;

/**
 * Who "me" is. The server and the hook each compute this on their own, on
 * every call, so they always agree (session IDs can't be used: the two sides
 * see different ones after `--continue`). Resolution order:
 *
 *   1. PHONELINE_AGENT, if set
 *   2. the current git branch
 *   3. on a detached HEAD or outside git, the directory's basename
 */
export function agentName(dir = projectDir()): string {
  return agentIdentity(dir).name;
}

export type NameSource = "PHONELINE_AGENT" | "git branch" | "folder name";

/** agentName, plus where the name came from, for people deciding how to rename. */
export function agentIdentity(dir = projectDir()): { name: string; source: NameSource } {
  const fromEnv = process.env.PHONELINE_AGENT?.trim();
  if (fromEnv) return { name: cleanName(fromEnv), source: "PHONELINE_AGENT" };
  const branch = currentBranch(dir);
  if (branch) return { name: cleanName(branch), source: "git branch" };
  return { name: cleanName(basename(dir)), source: "folder name" };
}

/** Limit names to [A-Za-z0-9._/-] and 64 chars. */
export function cleanName(raw: string): string {
  const name = raw.replace(/[^A-Za-z0-9._/-]+/g, "-").slice(0, MAX_NAME);
  return name || "agent";
}

// `symbolic-ref` also works on an unborn branch, where `rev-parse --abbrev-ref
// HEAD` fails. With -q it exits non-zero, silently, on a detached HEAD.
function currentBranch(dir: string): string | undefined {
  try {
    return (
      execFileSync("git", ["symbolic-ref", "--short", "-q", "HEAD"], {
        cwd: dir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim() || undefined
    );
  } catch {
    return undefined;
  }
}
