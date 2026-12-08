import { spawn } from "node:child_process";
import { constants } from "node:os";
import { cleanName } from "./identity.js";
import { isSetUp } from "./init.js";
import { isOn } from "./state.js";
import { currentRepo } from "./store.js";

/** Why `name` wouldn't be connected if it joined now, or undefined when it would. */
export function notReady(name: string): string | undefined {
  if (!isSetUp()) return `phoneline isn't set up, so "${name}" won't have its tools. Run \`phoneline on\` first.`;
  if (!isOn(currentRepo().key)) {
    return `phoneline is off here, so "${name}" won't hear from anyone. Run \`phoneline on\` first.`;
  }
  return undefined;
}

/**
 * `phoneline join <name> [claude args...]`: start Claude Code here as agent
 * `name`. Same as `PHONELINE_AGENT=<name> claude ...`, easier to remember.
 * Resolves with claude's exit code.
 */
export function runJoin(args: string[], spawnClaude = spawn, check = notReady): Promise<number> {
  const [raw, ...rest] = args;
  if (!raw || raw.startsWith("-")) {
    console.error("Usage: phoneline join <name> [claude options]\nExample: phoneline join api");
    return Promise.resolve(1);
  }
  const name = cleanName(raw);
  const problem = check(name);
  if (problem) console.error(problem);
  console.error(`☎  Joining as "${name}". Other agents can reach you with ask(to: "${name}").`);

  return new Promise((resolvePromise) => {
    const child = spawnClaude("claude", rest, { stdio: "inherit", env: { ...process.env, PHONELINE_AGENT: name } });
    // Ctrl-C reaches claude directly (same terminal), where it interrupts a
    // turn rather than quitting, so this wrapper must not exit on it and
    // orphan claude. A SIGTERM or SIGHUP aimed at the wrapper is passed on.
    const ignore = () => {};
    const forward = (signal: NodeJS.Signals) => child.kill(signal);
    process.on("SIGINT", ignore);
    process.on("SIGTERM", forward);
    process.on("SIGHUP", forward);
    const done = (code: number) => {
      process.off("SIGINT", ignore);
      process.off("SIGTERM", forward);
      process.off("SIGHUP", forward);
      resolvePromise(code);
    };
    child.on("error", (err: NodeJS.ErrnoException) => {
      console.error(
        err.code === "ENOENT" ? "The `claude` command isn't on your PATH. Install Claude Code first." : String(err),
      );
      done(1);
    });
    // Killed by a signal: exit as a shell would, 128 + its number.
    child.on("exit", (code, signal) => done(code ?? (signal ? 128 + (constants.signals[signal] ?? 0) : 0)));
  });
}
