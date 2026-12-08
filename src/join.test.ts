import { describe, expect, it, vi } from "vitest";
import { EventEmitter } from "node:events";
import { runJoin } from "./join.js";

describe("runJoin", () => {
  const ready = () => undefined;
  const fakeSpawn = (exit: { code?: number; signal?: NodeJS.Signals; error?: NodeJS.ErrnoException }) => {
    const calls: { cmd: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
    const spawn = ((cmd: string, args: string[], o: { env: NodeJS.ProcessEnv }) => {
      calls.push({ cmd, args, env: o.env });
      const child = Object.assign(new EventEmitter(), { kill: () => true });
      setImmediate(() => (exit.error ? child.emit("error", exit.error) : child.emit("exit", exit.signal ? null : (exit.code ?? 0), exit.signal ?? null)));
      return child;
    }) as unknown as typeof import("node:child_process").spawn;
    return { spawn, calls };
  };

  it("starts claude under the given name, passing other options through", async () => {
    const { spawn, calls } = fakeSpawn({ code: 3 });
    expect(await runJoin(["api", "--continue"], spawn, ready)).toBe(3);
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe("claude");
    expect(calls[0].args).toEqual(["--continue"]);
    expect(calls[0].env.PHONELINE_AGENT).toBe("api");
  });

  it("cleans the name, and needs one", async () => {
    const { spawn, calls } = fakeSpawn({});
    await runJoin(["the api!"], spawn, ready);
    expect(calls[0].env.PHONELINE_AGENT).toBe("the-api-");
    expect(await runJoin([], spawn, ready)).toBe(1);
    expect(await runJoin(["--continue"], spawn, ready)).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("fails cleanly without claude installed", async () => {
    const { spawn } = fakeSpawn({ error: Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }) });
    expect(await runJoin(["api"], spawn, ready)).toBe(1);
  });

  it("exits as a shell would when claude is killed by a signal", async () => {
    const { spawn } = fakeSpawn({ signal: "SIGTERM" });
    expect(await runJoin(["api"], spawn, ready)).toBe(143);
  });

  it("says why the agent won't be connected, and starts it anyway", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const { spawn, calls } = fakeSpawn({});
    await runJoin(["api"], spawn, (name) => `not set up for ${name}`);
    expect(errors.mock.calls.flat()).toContain("not set up for api");
    expect(calls).toHaveLength(1);
    errors.mockRestore();
  });
});
