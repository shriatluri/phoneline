// node hidden.mjs <repo>: end-to-end checks on a group's merged result.
// Prints JSON. The agents never see this file. It accepts either naming the
// agents might pick (listAllAccounts or listAllUsers, getAccount or getUser).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const repo = process.argv[2];
const r = {};
const check = async (name, fn) => { try { r[name] = (await fn()) ? "PASS" : "FAIL"; } catch (e) { r[name] = `FAIL (${String(e.message ?? e).split("\n")[0].slice(0, 90)})`; } };
const imp = (f) => import(join(repo, f) + `?t=${Date.now()}`);

const { createServer } = await imp("api/server.js");
const store = await imp("api/store.js");
const server = createServer().listen(0);
await new Promise((ok) => server.once("listening", ok));
const base = `http://localhost:${server.address().port}`;
const get = async (p) => { const res = await fetch(base + p); return { status: res.status, body: await res.json() }; };
const post = (p, b) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((x) => x.json());
store.reset?.();
const made = [];
for (const n of ["ann", "bob", "cy", "dee", "eve"]) made.push(await post("/accounts", { name: n, email: `${n}@x.io`, team: "t" }));

await check("POST /accounts creates with a UUID id", () => made.every((u) => /^[0-9a-f-]{36}$/i.test(String(u.id))));
await check("/users is gone", async () => (await get("/users")).status === 404);
await check("GET /accounts/:id works with UUID", async () => (await get(`/accounts/${made[2].id}`)).body.name === "cy");
await check("cursor pagination walks all 5, next_cursor null at end", async () => {
  const seen = []; let cursor = null; let guard = 0;
  do { const { body } = await get(`/accounts?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`); seen.push(...body.items); cursor = body.next_cursor; } while (cursor && ++guard < 10);
  return seen.length === 5 && cursor === null;
});

const { createClient } = await imp("client/sdk.js");
const client = createClient(base);
const listAll = client.listAllAccounts ?? client.listAllUsers;
await check("sdk list-all helper returns all 5", async () => (await listAll()).length === 5);
await check("sdk retries a 5xx", async () => {
  let n = 0;
  const flaky = async (url, init) => (++n < 2 ? new Response(JSON.stringify({ error: "boom" }), { status: 503 }) : fetch(url, init));
  const c = createClient(base, { fetchImpl: flaky, retryDelayMs: 1, baseDelayMs: 1, delay: () => Promise.resolve(), sleep: () => Promise.resolve() });
  const getOne = c.getAccount ?? c.getUser;
  return (await getOne(made[0].id)).name === "ann" && n >= 2;
});

const { renderUsersPage } = await imp("web/usersPage.js");
await check("web: first page has a Load more link to a cursor", async () => /load more/i.test(await renderUsersPage(client)) && /cursor=/.test(await renderUsersPage(client)));
await check("web: last page hides Load more", async () => {
  let html = await renderUsersPage(client); let guard = 0;
  while (/load more/i.test(html) && guard++ < 5) {
    const cursor = decodeURIComponent(html.match(/cursor=([^"&'>\s]+)/)[1]);
    html = await renderUsersPage(client, cursor);
  }
  return !/load more/i.test(html) && guard > 0;
});

await check("cli export prints header + all 5 rows", async () => {
  const out = await new Promise((ok, bad) => {
    import("node:child_process").then(({ execFile }) => execFile(process.execPath, [join(repo, "cli/index.js"), "users", "export"], { env: { ...process.env, TEAMBOARD_URL: base }, timeout: 15000 }, (e, so) => (e ? bad(e) : ok(so))));
  });
  const lines = out.trim().split("\n");
  return lines[0].trim() === "id,name,email,team" && lines.length === 6;
});

const docs = readFileSync(join(repo, "docs/API.md"), "utf8");
// A "?page= was removed" note is fine; documenting GET /users as live is not.
await check("docs: /accounts, next_cursor, UUID, no GET /users", () => /\/accounts/.test(docs) && /next_cursor/.test(docs) && /uuid/i.test(docs) && !/GET \/users/.test(docs));
server.close();
await check("repo's own tests pass", () => { execFileSync(process.execPath, ["--test"], { cwd: repo, stdio: "pipe", timeout: 60000 }); return true; });
console.log(JSON.stringify(r, null, 2));
