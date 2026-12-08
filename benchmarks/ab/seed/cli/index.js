#!/usr/bin/env node
// teamboard CLI. Usage: teamboard users list [--page N]
import { createClient } from "../client/sdk.js";

const client = createClient(process.env.TEAMBOARD_URL ?? "http://localhost:3000");
const [resource, action, ...args] = process.argv.slice(2);

if (resource === "users" && action === "list") {
  const pageFlag = args.indexOf("--page");
  const page = pageFlag >= 0 ? Number(args[pageFlag + 1]) : 1;
  const { users } = await client.listUsers(page);
  for (const u of users) console.log(`${u.id}\t${u.name}\t${u.team}`);
} else {
  console.error("Usage: teamboard users list [--page N]");
  process.exitCode = 1;
}
