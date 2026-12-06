import { describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { runJoin } from "./join.js";

describe("runJoin", () => {
  const fakeSpawn = (exit: { code?: number; error?: NodeJS.ErrnoException }) => {
    const calls: { cmd: string; args: string[]; env: NodeJS.ProcessEnv }[] = [];
    const spawn = ((cmd: string, args: string[], o: { env: NodeJS.ProcessEnv }) => {
      calls.push({ cmd, args, env: o.env });
      const child = Object.assign(new EventEmitter(), { kill: () => true });
      setImmediate(() => (exit.error ? child.emit("error", exit.error) : child.emit("exit", exit.code ?? 0, null)));
      return child;
    }) as unknown as typeof import("node:child_process").spawn;
    return { spawn, calls };
  };

  it("starts claude under the given name, passing other options through", async () => {
    const { spawn, calls } = fakeSpawn({ code: 3 });
    expect(await runJoin(["api", "--continue"], spawn)).toBe(3);
    expect(calls).toHaveLength(1);
    expect(calls[0].cmd).toBe("claude");
    expect(calls[0].args).toEqual(["--continue"]);
    expect(calls[0].env.PHONELINE_AGENT).toBe("api");
  });

  it("cleans the name, and needs one", async () => {
    const { spawn, calls } = fakeSpawn({});
    await runJoin(["the api!"], spawn);
    expect(calls[0].env.PHONELINE_AGENT).toBe("the-api-");
    expect(await runJoin([], spawn)).toBe(1);
    expect(await runJoin(["--continue"], spawn)).toBe(1);
    expect(calls).toHaveLength(1);
  });

  it("fails cleanly without claude installed", async () => {
    const { spawn } = fakeSpawn({ error: Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }) });
    expect(await runJoin(["api"], spawn)).toBe(1);
  });
});
