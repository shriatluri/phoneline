import { type InitOptions, SERVER_NAME, isSetUp, resolve, runInit } from "./init.js";
import { type State, isOn, readState, setOn } from "./state.js";
import { type Repo, currentRepo } from "./store.js";

// `phoneline on` and `phoneline off`: flip the switch in state.json, which
// running servers and the hook follow without a restart.

/** A one-line description of what is on, from `state`, for `repo`. */
export function describeState(state: State, repo: Repo): string {
  if (state.off) return "off everywhere";
  if (!isOn(repo.key, state)) return `off for ${repo.name}, on elsewhere`;
  const offCount = state.offRepos?.length ?? 0;
  return offCount > 0 ? `on (off for ${offCount} other repo${offCount === 1 ? "" : "s"})` : "on";
}

/**
 * `phoneline on [--repo]`. Sets phoneline up first if it isn't (no hook in
 * settings.json, or no MCP server registered with Claude Code), so this is
 * the one command a new user needs. Returns the exit code.
 */
export function runOn(repoOnly: boolean, opts: InitOptions = {}, repo = currentRepo()): number {
  const log = opts.log ?? ((line: string) => console.log(line));
  const { claude } = resolve(opts);
  const fresh = !isSetUp(opts) || claude(["mcp", "get", SERVER_NAME]).status !== 0;
  const before = readState();
  const wasOn = repoOnly ? isOn(repo.key, before) : !before.off && !before.offRepos?.length;
  if (fresh) {
    const code = runInit(opts);
    if (code !== 0) return code;
    log("");
  }
  const state = setOn(true, repoOnly ? repo.key : undefined);
  const where = repoOnly ? `for this repo (${repo.name})` : "everywhere";
  if (state.off) {
    log(`phoneline is on for this repo (${repo.name}), but still off everywhere else. Run \`phoneline on\` to turn it all on.`);
  } else {
    log(
      fresh
        ? `phoneline is on ${where}.`
        : wasOn
          ? `phoneline is already on ${where}.`
          : `phoneline is on ${where}. Open Claude Code sessions get its tools back within a few seconds.`,
    );
  }
  return 0;
}

/** `phoneline off [--repo]`: hide the tools and silence the hook, without uninstalling. */
export function runOff(repoOnly: boolean, opts: InitOptions = {}, repo = currentRepo()): number {
  const log = opts.log ?? ((line: string) => console.log(line));
  setOn(false, repoOnly ? repo.key : undefined);
  log(
    [
      `phoneline is off ${repoOnly ? `for this repo (${repo.name})` : "everywhere"}. Within a few seconds its tools disappear from open`,
      "Claude Code sessions and the unread hints stop. Nothing is deleted.",
      `Turn it back on with \`phoneline on${repoOnly ? " --repo" : ""}\`.`,
    ].join("\n"),
  );
  return 0;
}
