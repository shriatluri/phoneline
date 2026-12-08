import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isOn, readState, setOn } from "./state.js";

describe("state", () => {
  let dir: string;
  let path: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "phoneline-state-"));
    path = join(dir, "nested", "state.json");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("is on when there is no file, or a broken one", () => {
    expect(readState(path)).toEqual({});
    expect(isOn("app-1", readState(path))).toBe(true);
    writeFileSync(join(dir, "bad.json"), "{not json");
    expect(readState(join(dir, "bad.json"))).toEqual({});
  });

  it("ignores fields of the wrong type in a hand-edited file", () => {
    writeFileSync(join(dir, "edited.json"), JSON.stringify({ off: "yes", offRepos: "my-app-1234abcd" }));
    expect(readState(join(dir, "edited.json"))).toEqual({});
    writeFileSync(join(dir, "mixed.json"), JSON.stringify({ offRepos: ["app-1", 5] }));
    expect(readState(join(dir, "mixed.json"))).toEqual({ offRepos: ["app-1"] });
    expect(isOn("my-app", readState(join(dir, "edited.json")))).toBe(true);
  });

  it("turns off and on everywhere", () => {
    setOn(false, undefined, path);
    expect(isOn("app-1", readState(path))).toBe(false);
    setOn(true, undefined, path);
    expect(isOn("app-1", readState(path))).toBe(true);
  });

  it("turns off one repo, and on everywhere clears it", () => {
    setOn(false, "app-1", path);
    setOn(false, "web-2", path);
    expect(readState(path)).toEqual({ offRepos: ["app-1", "web-2"] });
    expect(isOn("app-1", readState(path))).toBe(false);
    expect(isOn("other-3", readState(path))).toBe(true);

    setOn(true, "app-1", path);
    expect(readState(path)).toEqual({ offRepos: ["web-2"] });
    setOn(true, undefined, path);
    expect(readState(path)).toEqual({});
  });

  it("keeps a repo on-switch separate from off everywhere", () => {
    setOn(false, undefined, path);
    setOn(true, "app-1", path);
    expect(isOn("app-1", readState(path))).toBe(false); // still off everywhere
  });
});
