import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type InitOptions, isSetUp } from "./init.js";
import { readState } from "./state.js";
import type { Repo } from "./store.js";
import { describeState, runOff, runOn } from "./toggle.js";

describe("on and off", () => {
  let dir: string;
  let lines: string[];
  let claudeCalls: string[][];
  const env = { ...process.env };
  const repo: Repo = { key: "app-1a2b3c4d", name: "app", dbPath: "/tmp/app.db" };

  const opts = (): InitOptions => {
    const distDir = join(dir, "dist");
    mkdirSync(distDir, { recursive: true });
    writeFileSync(join(distDir, "cli.js"), "");
    writeFileSync(join(distDir, "hook.js"), "");
    return {
      configDir: join(dir, ".claude"),
      distDir,
      nodePath: "/opt/node/bin/node",
      log: (l) => lines.push(l),
      claude: (args) => (claudeCalls.push(args), { status: 0, output: "" }),
    };
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "phoneline-cmd-"));
    process.env.PHONELINE_HOME = join(dir, "home");
    lines = [];
    claudeCalls = [];
  });

  afterEach(() => {
    process.env = { ...env };
    rmSync(dir, { recursive: true, force: true });
  });

  it("on sets phoneline up the first time, and only the first time", () => {
    const o = opts();
    expect(isSetUp(o)).toBe(false);
    expect(runOn(false, o, repo)).toBe(0);
    expect(isSetUp(o)).toBe(true);
    expect(claudeCalls.some((c) => c[1] === "add")).toBe(true);
    expect(lines.at(-1)).toBe("phoneline is on everywhere.");

    claudeCalls = [];
    runOn(false, o, repo);
    expect(claudeCalls).toEqual([]);
    expect(lines.at(-1)).toContain("get its tools back");
  });

  it("off and on, everywhere or for one repo", () => {
    const o = opts();
    runOn(false, o, repo);

    runOff(true, o, repo);
    expect(readState()).toEqual({ offRepos: ["app-1a2b3c4d"] });
    expect(lines.at(-1)).toContain("Turn it back on with `phoneline on --repo`.");
    expect(describeState(readState(), repo)).toBe("off for app, on elsewhere");

    runOff(false, o, repo);
    expect(describeState(readState(), repo)).toBe("off everywhere");
    runOn(true, o, repo);
    expect(lines.at(-1)).toContain("still off everywhere else");
    runOn(false, o, repo);
    expect(readState()).toEqual({});
    expect(describeState(readState(), repo)).toBe("on");
  });
});
