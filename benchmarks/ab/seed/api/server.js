import http from "node:http";
import { PAGE_SIZE } from "../shared/types.js";
import { parseUserId, validateNewUser } from "../shared/validate.js";
import * as store from "./store.js";

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : undefined;
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const parts = url.pathname.split("/").filter(Boolean);

    // GET /users?page=N
    if (req.method === "GET" && parts.length === 1 && parts[0] === "users") {
      const page = Number(url.searchParams.get("page") ?? "1");
      if (!Number.isInteger(page) || page < 1) return send(res, 400, { error: "page must be a positive integer" });
      return send(res, 200, store.listUsers(page, PAGE_SIZE));
    }

    // GET /users/:id
    if (req.method === "GET" && parts.length === 2 && parts[0] === "users") {
      const id = parseUserId(parts[1]);
      if (id === null) return send(res, 400, { error: "invalid id" });
      const user = store.getUser(id);
      return user ? send(res, 200, user) : send(res, 404, { error: "not found" });
    }

    // POST /users
    if (req.method === "POST" && parts.length === 1 && parts[0] === "users") {
      const body = await readJson(req).catch(() => null);
      const error = validateNewUser(body);
      if (error) return send(res, 400, { error });
      return send(res, 201, store.createUser(body));
    }

    send(res, 404, { error: "no such route" });
  });
}
