import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { hookContext, notedPath, runHook, unreadHint } from "./hook.js";
import { setOn } from "./state.js";
import { Store } from "./store.js";

describe("unreadHint", () => {
  let dir: string;
  let dbPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "phoneline-hook-"));
    dbPath = join(dir, "repo.db");
  });

  afterEach(() => {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
  });

  it("throws on a missing DB rather than creating one", () => {
    expect(() => unreadHint(dbPath, "me")).toThrow();
  });

  it("is silent at zero, and counts questions for me", () => {
    const store = new Store(dbPath);
    store.setStatus("me", "my own");
    expect(unreadHint(dbPath, "me")).toBeUndefined();

    store.setStatus("api", "busy");
    expect(unreadHint(dbPath, "me")).toBe("phoneline: 1 unread. Call inbox.");
    store.createThread("api", "q1", "me");
    expect(unreadHint(dbPath, "me")).toBe("phoneline: 2 unread (1 question for you). Call inbox.");
    store.createThread("ui", "q2", "me");
    store.createThread("ui", "q3"); // for anyone: unread, but not "for you"
    expect(unreadHint(dbPath, "me")).toBe("phoneline: 4 unread (2 questions for you). Call inbox.");

    store.setCursor("me", store.currentSeq());
    expect(unreadHint(dbPath, "me")).toBeUndefined();
    store.close();
  });

  it("reads while another connection is writing, and from a read-only file", () => {
    const writer = new Store(dbPath);
    writer.setStatus("api", "busy");
    writer.db.prepare("BEGIN IMMEDIATE").run(); // hold the write lock
    expect(unreadHint(dbPath, "me")).toBe("phoneline: 1 unread. Call inbox.");
    writer.db.prepare("ROLLBACK").run();
    writer.close();

    chmodSync(dbPath, 0o444);
    expect(unreadHint(dbPath, "me")).toBe("phoneline: 1 unread. Call inbox.");
  });
});

describe("hookContext", () => {
  let dir: string;
  let dbPath: string;
  let store: Store;
  const prompt = { hook_event_name: "UserPromptSubmit" };
  const tool = { hook_event_name: "PostToolUse", tool_name: "Bash" };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "phoneline-hookctx-"));
    dbPath = join(dir, "repo.db");
    store = new Store(dbPath);
  });

  afterEach(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("after a tool call, reports new items once, then only newer ones", () => {
    expect(hookContext(tool, dbPath, "me")).toBeUndefined();
    store.setStatus("api", "renamed /users");
    expect(hookContext(tool, dbPath, "me")).toBe("phoneline: 1 unread. Call inbox.");
    expect(hookContext(tool, dbPath, "me")).toBeUndefined(); // already said so
    store.createThread("api", "ok?", "me");
    expect(hookContext(tool, dbPath, "me")).toBe("phoneline: 2 unread (1 question for you). Call inbox.");
    expect(existsSync(notedPath(dbPath, "me"))).toBe(true);
  });

  it("before a prompt, reports anything unread, every time", () => {
    store.setStatus("api", "renamed /users");
    expect(hookContext(prompt, dbPath, "me")).toBe("phoneline: 1 unread. Call inbox.");
    expect(hookContext(prompt, dbPath, "me")).toBe("phoneline: 1 unread. Call inbox.");
    expect(hookContext(tool, dbPath, "me")).toBeUndefined(); // the prompt hint covered it
  });

  it("stays quiet when it can't tell which event it is", () => {
    store.setStatus("api", "renamed /users");
    expect(hookContext({}, dbPath, "me")).toBeUndefined();
    expect(hookContext({ hook_event_name: "Stop" }, dbPath, "me")).toBeUndefined();
  });

  it("ignores a stale record from a database that was recreated", () => {
    store.setStatus("api", "renamed /users");
    mkdirSync(dirname(notedPath(dbPath, "me")), { recursive: true });
    writeFileSync(notedPath(dbPath, "me"), "999"); // ahead of this DB's counter
    expect(hookContext(tool, dbPath, "me")).toBe("phoneline: 1 unread. Call inbox.");
    expect(hookContext(tool, dbPath, "me")).toBeUndefined();
  });

  it("stays quiet after phoneline's own tools", () => {
    store.setStatus("api", "renamed /users");
    expect(hookContext({ ...tool, tool_name: "mcp__phoneline__post_status" }, dbPath, "me")).toBeUndefined();
  });

  it("tracks each agent separately, including names with slashes", () => {
    store.setStatus("api", "renamed /users");
    expect(hookContext(tool, dbPath, "feature/ui")).toBeDefined();
    expect(hookContext(tool, dbPath, "docs")).toBeDefined();
  });
});

describe("runHook", () => {
  let dir: string;
  const env = { ...process.env };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "phoneline-run-"));
    process.env.PHONELINE_HOME = dir;
    process.env.PHONELINE_DB = join(dir, "repo.db");
    process.env.PHONELINE_AGENT = "me";
  });

  afterEach(() => {
    process.env = { ...env };
    rmSync(dir, { recursive: true, force: true });
  });

  const output = () => {
    let out = "";
    const write = process.stdout.write;
    process.stdout.write = ((chunk: string) => ((out += chunk), true)) as typeof process.stdout.write;
    try {
      runHook({ hook_event_name: "PostToolUse", tool_name: "Edit" });
    } finally {
      process.stdout.write = write;
    }
    return out;
  };

  it("adds context for the event it ran on, and nothing while phoneline is off", () => {
    const store = new Store(process.env.PHONELINE_DB!);
    store.setStatus("api", "busy");
    store.close();

    setOn(false);
    expect(output()).toBe("");
    setOn(true);
    expect(JSON.parse(output())).toEqual({
      hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "phoneline: 1 unread. Call inbox." },
    });
  });
});
