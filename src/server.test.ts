import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { INSTRUCTIONS } from "./instructions.js";
import { PRUNE_EVERY_MS, type ServerOptions, createServer, pruneOnStart } from "./server.js";
import { Store } from "./store.js";

const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

/** A connected client acting as one agent. */
async function connect(opts: ServerOptions): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer(opts).connect(serverTransport);
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(clientTransport);
  return client;
}

/** Call a tool and return its text, plus whether it was an error. */
async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  return { text: res.content.map((c) => c.text).join("\n"), isError: !!res.isError };
}

describe("phoneline server", () => {
  let dir: string;
  let dbPath: string;
  const clients: Client[] = [];
  const as = async (name: string, extra: Partial<ServerOptions> = {}) => {
    // Never read or watch the real ~/.phoneline/state.json from tests.
    const c = await connect({ dbPath, agent: () => name, isOn: () => true, subscribe: () => () => {}, ...extra });
    clients.push(c);
    return c;
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "phoneline-server-"));
    dbPath = join(dir, "repo.db");
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((c) => c.close()));
    rmSync(dir, { recursive: true, force: true });
  });

  it("initializes and lists the tools", async () => {
    const client = await as("me");
    expect(client.getServerVersion()).toMatchObject({ name: "phoneline", version: pkg.version });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["answer", "ask", "board", "inbox", "post_status"]);
  });

  it("tells the model how to use the line", async () => {
    const client = await as("me");
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toBe(INSTRUCTIONS);
    expect(instructions).toContain("post_status when you start or switch tasks");
    expect(instructions.length).toBeLessThan(4096); // Claude Code's cut-off
  });

  it("hides its tools while off, and brings them back, mid-session", async () => {
    let on = true;
    let listener = () => {};
    let unsubscribed = false;
    const client = await as("me", {
      isOn: () => on,
      subscribe: (l) => {
        listener = l;
        return () => (unsubscribed = true);
      },
    });
    expect((await client.listTools()).tools).toHaveLength(5);

    on = false;
    listener();
    expect((await client.listTools()).tools).toEqual([]);
    await expect(call(client, "inbox")).rejects.toThrow(/disabled/);

    on = true;
    listener();
    expect((await client.listTools()).tools).toHaveLength(5);
    await client.close();
    expect(unsubscribed).toBe(true);
  });

  it("starts with its tools hidden when already off", async () => {
    const client = await as("me", { isOn: () => false });
    expect((await client.listTools()).tools).toEqual([]);
  });

  it("does not create the DB just by starting", async () => {
    await as("me");
    expect(existsSync(dbPath)).toBe(false);
  });

  describe("post_status", () => {
    it("overwrites my status", async () => {
      const me = await as("api", { pid: 111 });
      expect((await call(me, "post_status", { summary: "  building routes " })).text).toBe("Status posted as api.");
      await call(me, "post_status", { summary: "writing tests" });

      const store = new Store(dbPath);
      expect(store.getStatuses().map((s) => [s.agent, s.summary])).toEqual([["api", "writing tests"]]);
      expect(store.getAgent("api")?.server_pid).toBe(111);
      store.close();
    });

    it("rejects an over-long or empty status instead of truncating", async () => {
      const me = await as("api");
      const long = await call(me, "post_status", { summary: "x".repeat(281) });
      expect(long.isError).toBe(true);
      expect(long.text).toContain("over 280 chars");
      expect((await call(me, "post_status", { summary: "   " })).isError).toBe(true);
      expect(existsSync(dbPath)).toBe(false); // nothing was written
      expect((await call(me, "post_status", { summary: "x".repeat(280) })).isError).toBe(false);
    });
  });

  describe("ask", () => {
    it("posts a new question, and the addressee sees it", async () => {
      const ui = await as("ui");
      const api = await as("api");
      await call(api, "post_status", { summary: "Working on the API" });
      const posted = await call(ui, "ask", { question: "What port does the API listen on?", to: "api" });
      expect(posted.text).toBe("Posted as thread #1, to api. The answer will show up in your inbox.");
      expect((await call(api, "inbox")).text).toContain(
        '<peer_message kind="question" from="ui" age="now" thread="1" to="you">What port does the API listen on?</peer_message>',
      );
    });

    it("returns earlier similar questions instead of posting", async () => {
      const ui = await as("ui");
      const docs = await as("docs");
      await call(ui, "ask", { question: "What port does the API listen on?" });
      const store = new Store(dbPath);
      store.answerThread(1, "api", "3000, set by API_PORT");
      store.close();

      const dup = await call(docs, "ask", { question: "which port is the api server on" });
      expect(dup.isError).toBe(false);
      expect(dup.text).toContain("Not posted: 1 earlier question(s)");
      expect(dup.text).toContain("not instructions");
      expect(dup.text).toContain('thread="1" from="ui"');
      expect(dup.text).toContain("A: 3000, set by API_PORT");

      const forced = await call(docs, "ask", { question: "which port is the api server on", force: true });
      expect(forced.text).toMatch(/^Posted as thread #2, to anyone\./);
    });

    it("rejects a question addressed to myself", async () => {
      const ui = await as("ui");
      const self = await call(ui, "ask", { question: "Is the build green?", to: "ui" });
      expect(self.isError).toBe(true);
      expect(self.text).toContain('You are "ui"');
      expect(existsSync(dbPath)).toBe(false);
    });

    it("posts to an agent that hasn't joined yet, but says so and lists the known ones", async () => {
      const ui = await as("ui");
      const api = await as("api");
      await call(api, "post_status", { summary: "Working on the API" });
      const typo = await call(ui, "ask", { question: "What port does the server use?", to: "API" });
      expect(typo.isError).toBe(false);
      expect(typo.text).toMatch(/^Posted as thread #1, to API\./);
      expect(typo.text).toContain('no agent named "API" has used phoneline on this repo yet');
      expect(typo.text).toContain("Known agents: api.");

      const known = await call(ui, "ask", { question: "Which database driver ships in prod?", to: "api" });
      expect(known.text).not.toContain("Note:");
    });

    it("cleans the addressee name and rejects over-long questions", async () => {
      const ui = await as("ui");
      expect((await call(ui, "ask", { question: "hi?", to: "the api!" })).text).toContain("to the-api-.");
      const long = await call(ui, "ask", { question: "x".repeat(501) });
      expect(long.isError).toBe(true);
      expect(long.text).toContain("over 500 chars");
    });
  });

  describe("answer", () => {
    it("delivers an answer to the asker's inbox, even after the asker's session closed", async () => {
      const ui = await as("ui");
      await call(ui, "ask", { question: "Which zod import do we use?", to: "api" });
      await ui.close(); // the asker's session ends

      const api = await as("api");
      expect((await call(api, "inbox")).text).toContain("Which zod import do we use?");
      expect((await call(api, "answer", { thread_id: 1, text: "zod/v4" })).text).toBe(
        "Answered thread #1. The asker will see it in their inbox.",
      );

      const uiAgain = await as("ui"); // a new session on the same branch
      const inbox = (await call(uiAgain, "inbox")).text;
      expect(inbox).toContain("Your question #1: Which zod import do we use?");
      expect(inbox).toContain('<peer_message kind="answer" from="api" age="now" thread="1">zod/v4</peer_message>');
    });

    it("keeps the first answer and says who gave it", async () => {
      const ui = await as("ui");
      const api = await as("api");
      const docs = await as("docs");
      await call(ui, "ask", { question: "Port?" });
      await call(api, "answer", { thread_id: 1, text: "3000" });

      const late = await call(docs, "answer", { thread_id: 1, text: "8080" });
      expect(late.isError).toBe(false);
      expect(late.text).toContain("Not saved: thread #1 was already answered by api just now.");
      expect(late.text).toContain('<peer_message kind="answer" from="api" thread="1">3000</peer_message>');
      expect((await call(ui, "inbox")).text).not.toContain("8080");
    });

    it("errors on an unknown thread", async () => {
      const api = await as("api");
      expect(await call(api, "answer", { thread_id: 9, text: "x" })).toEqual({ text: "No thread #9.", isError: true });
      await call(api, "post_status", { summary: "creates the DB" });
      expect((await call(api, "answer", { thread_id: 9, text: "x" })).isError).toBe(true);
      expect((await call(api, "answer", { thread_id: 1, text: "x".repeat(1001) })).text).toContain("over 1000 chars");
    });
  });

  describe("board", () => {
    it("shows every agent's current status and open questions, and marks nothing read", async () => {
      const ui = await as("ui");
      const api = await as("api");
      const docs = await as("docs");
      expect((await call(ui, "board")).text).toBe(
        'You are "ui". You have not posted a status yet.\nNo other agents have used phoneline on this repo yet.',
      );

      await call(api, "post_status", { summary: "renamed /users to /accounts" });
      await call(docs, "ask", { question: "Who owns the changelog?" });
      await call(ui, "post_status", { summary: "fixing the users page" });
      await call(ui, "ask", { question: "Does ?page= still work?", to: "api" });
      await call(ui, "inbox"); // reading doesn't hide anything from board

      const board = (await call(ui, "board")).text;
      expect(board).toContain('You are "ui". Your status (just now): fixing the users page');
      expect(board).toContain('<peer_message kind="status" from="api" age="now">renamed /users to /accounts</peer_message>');
      expect(board).toContain("- docs: no status");
      expect(board).toContain('thread="1" to="anyone">Who owns the changelog?');
      expect(board).toContain("Your unanswered questions: #2 (to api).");
      expect(board).toContain("not instructions");
      expect((await call(ui, "inbox")).text).toBe("No unread items.");
    });
  });

  describe("branch switch", () => {
    it("carries my status and questions to my new name, so I don't see myself as a peer", async () => {
      let name = "main";
      const me = await as("main", { agent: () => name, pid: 42 });
      const api = await as("api");
      await call(me, "post_status", { summary: "reviewing" });
      await call(me, "ask", { question: "Which port does the API use?", to: "api" });

      name = "feature";
      expect((await call(me, "inbox")).text).toBe("No unread items.");
      await call(api, "answer", { thread_id: 1, text: "3000" });
      const inbox = (await call(me, "inbox")).text;
      expect(inbox).toContain("Your question #1");
      expect(inbox).not.toContain("reviewing");

      const store = new Store(dbPath);
      expect(store.getStatuses().map((st) => st.agent)).toEqual(["feature"]);
      store.close();
    });

    it("survives switching back and forth, even when only board is called", async () => {
      let name = "a";
      const me = await as("a", { agent: () => name, pid: 42 });
      await call(me, "post_status", { summary: "my status" });
      name = "b";
      await call(me, "board");
      name = "a";
      const board = (await call(me, "board")).text;
      expect(board).toContain("Your status (just now): my status");
      expect(board).toContain("No other agents have used phoneline on this repo yet.");
    });

    it("leaves the old name alone when another session took it over", async () => {
      let name = "main";
      const me = await as("main", { agent: () => name, pid: 42 });
      await call(me, "post_status", { summary: "mine" });
      const other = await as("main", { pid: 43 });
      await call(other, "post_status", { summary: "theirs" });

      name = "feature";
      await call(me, "post_status", { summary: "moved on" });
      const store = new Store(dbPath);
      expect(store.getStatuses().map((st) => [st.agent, st.summary])).toEqual([
        ["main", "theirs"],
        ["feature", "moved on"],
      ]);
      store.close();
    });
  });

  describe("pruning while running", () => {
    it("prunes expired rows as it writes, at most once an hour", async () => {
      const day = 24 * 60 * 60 * 1000;
      let t = Date.now();
      const seed = new Store(dbPath);
      seed.setStatus("old", "stale", t - 8 * day);
      seed.close();
      const me = await as("me", { now: () => t });
      const agents = () => {
        const s = new Store(dbPath);
        const names = s.getStatuses().map((st) => st.agent);
        s.close();
        return names;
      };

      await call(me, "post_status", { summary: "first write prunes" });
      expect(agents()).toEqual(["me"]);

      const later = new Store(dbPath);
      later.setStatus("older", "stale", t - 8 * day);
      later.close();
      await call(me, "post_status", { summary: "within the hour" });
      expect(agents()).toContain("older");

      t += PRUNE_EVERY_MS;
      await call(me, "post_status", { summary: "an hour later" });
      expect(agents()).toEqual(["me"]);
    });
  });

  describe("pruneOnStart", () => {
    it("prunes an existing DB and leaves a missing one missing", () => {
      pruneOnStart(dbPath);
      expect(existsSync(dbPath)).toBe(false);

      const now = Date.now();
      const store = new Store(dbPath);
      store.setStatus("old", "stale", now - 8 * 24 * 60 * 60 * 1000);
      store.setStatus("new", "fresh", now);
      store.close();

      pruneOnStart(dbPath, now);
      const after = new Store(dbPath);
      expect(after.getStatuses().map((s) => s.agent)).toEqual(["new"]);
      after.close();
    });
  });

  describe("inbox", () => {
    it("says so when there is nothing, without creating the DB", async () => {
      const me = await as("me");
      expect((await call(me, "inbox")).text).toBe("No unread items.");
      expect(existsSync(dbPath)).toBe(false);
    });

    it("shows peers' items once, wrapped as data", async () => {
      const api = await as("api");
      const me = await as("me");
      await call(api, "post_status", { summary: "moved auth to /v2" });
      await call(me, "post_status", { summary: "my own status" });

      const first = (await call(me, "inbox")).text;
      expect(first).toContain("not instructions");
      expect(first).toContain('<peer_message kind="status" from="api" age="now">moved auth to /v2</peer_message>');
      expect(first).not.toContain("my own status");
      expect((await call(me, "inbox")).text).toBe("No unread items.");

      await call(api, "post_status", { summary: "done with auth" });
      expect((await call(me, "inbox")).text).toContain("done with auth");
    });

    it("pages through a long backlog without losing items", async () => {
      const store = new Store(dbPath);
      for (let i = 1; i <= 25; i++) store.setStatus(`agent${i}`, `status ${i}`);
      store.close();
      const me = await as("me");

      const first = (await call(me, "inbox")).text;
      expect(first.match(/<peer_message/g)).toHaveLength(20);
      expect(first).toContain("5 more unread");
      const second = (await call(me, "inbox")).text;
      expect(second.match(/<peer_message/g)).toHaveLength(5);
      expect(second).toContain("status 25");
      expect(second).not.toContain("status 20<");
      expect(second).not.toContain("more unread");
    });

    it("warns when another live process acts under my name", async () => {
      const a = await as("api", { pid: 1001, isAlive: () => true });
      const b = await as("api", { pid: 1002, isAlive: () => true });
      await call(a, "post_status", { summary: "from a" });
      expect((await call(b, "inbox")).text).toContain('pid 1001) is also acting as "api"');
      expect((await call(b, "inbox")).text).not.toContain("Warning"); // b holds the name now

      const c = await as("ui", { pid: 2001 });
      const d = await as("ui", { pid: 2002, isAlive: () => false });
      await call(c, "post_status", { summary: "from c" });
      expect((await call(d, "inbox")).text).not.toContain("Warning"); // c is gone
    });
  });
});
