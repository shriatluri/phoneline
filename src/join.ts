import { spawn } from "node:child_process";
import { cleanName } from "./identity.js";
import { isOn } from "./state.js";
import { currentRepo } from "./store.js";

/**
 * `phoneline join <name> [claude args...]`: start Claude Code here as agent
 * `name`. Same as `PHONELINE_AGENT=<name> claude ...`, easier to remember.
 * Resolves with claude's exit code.
 */
export function runJoin(args: string[], spawnClaude = spawn): Promise<number> {
  const [raw, ...rest] = args;
  if (!raw || raw.startsWith("-")) {
    console.error("Usage: phoneline join <name> [claude options]\nExample: phoneline join api");
    return Promise.resolve(1);
  }
  const name = cleanName(raw);
  if (!isOn(currentRepo().key)) {
    console.error(`phoneline is off here, so "${name}" won't hear from anyone. Run \`phoneline on\` first.`);
  }
  console.error(`☎  Joining as "${name}". Other agents can reach you with ask(to: "${name}").`);

  return new Promise((resolvePromise) => {
    const child = spawnClaude("claude", rest, { stdio: "inherit", env: { ...process.env, PHONELINE_AGENT: name } });
    // Ctrl-C reaches claude directly (same terminal), where it interrupts a
    // turn rather than quitting, so this wrapper must not exit on it and
    // orphan claude. A SIGTERM aimed at the wrapper is passed on.
    const ignore = () => {};
    const forward = () => child.kill("SIGTERM");
    process.on("SIGINT", ignore);
    process.on("SIGTERM", forward);
    const done = (code: number) => {
      process.off("SIGINT", ignore);
      process.off("SIGTERM", forward);
      resolvePromise(code);
    };
    child.on("error", (err: NodeJS.ErrnoException) => {
      console.error(
        err.code === "ENOENT" ? "The `claude` command isn't on your PATH. Install Claude Code first." : String(err),
      );
      done(1);
    });
    child.on("exit", (code, signal) => done(code ?? (signal ? 1 : 0)));
  });
}
