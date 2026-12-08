import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../api/server.js";
import { reset } from "../api/store.js";
import { createClient } from "../client/sdk.js";

let server, client;
before(async () => {
  server = createServer().listen(0);
  await new Promise((r) => server.once("listening", r));
  client = createClient(`http://localhost:${server.address().port}`);
});
after(() => server.close());
beforeEach(() => reset());

test("creates and fetches a user", async () => {
  const u = await client.createUser({ name: "Ada", email: "ada@x.io", team: "core" });
  assert.deepEqual(await client.getUser(u.id), u);
});

test("lists users a page at a time", async () => {
  for (const name of ["a", "b", "c"]) await client.createUser({ name, email: `${name}@x.io`, team: "t" });
  const first = await client.listUsers(1);
  assert.equal(first.users.length, 2);
  assert.equal(first.total, 3);
});
