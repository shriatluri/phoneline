// Scores one benchmark group, or compares two.
//   node grade.mjs <group-dir>                  -> JSON for that group
//   node grade.mjs --summary <A.json> <B.json>  -> side-by-side table
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "../..");
const AGENTS = ["api", "ids", "sdk", "web", "cli", "docs"];
/** How many checks hidden.mjs runs, so a crash still scores out of all of them. */
const HIDDEN_CHECKS = 11;

if (process.argv[2] === "--summary") {
  if (process.argv.length !== 5) {
    console.error("Usage: node grade.mjs --summary <A.json> <B.json>");
    process.exit(1);
  }
  summarize(...process.argv.slice(3).map((f) => JSON.parse(readFileSync(f, "utf8"))));
} else {
  console.log(JSON.stringify(grade(process.argv[2]), null, 2));
}

function grade(W) {
  const repo = join(W, "repo");
  const git = (...args) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const show = (branch, file) => { try { return git("show", `${branch}:${file}`); } catch { return ""; } };

  // Did each branch build against the interfaces the other agents changed?
  const branchChecks = {
    sdk: (s = show("sdk", "client/sdk.js")) => ({
      "uses /accounts": /\/accounts/.test(s),
      "walks next_cursor": /next_cursor/.test(s),
      "no numeric id coercion": !/Number\(id\)/.test(s),
    }),
    web: (s = show("web", "web/usersPage.js")) => ({
      "load more via cursor": /cursor/.test(s),
      "no page+1 arithmetic": !/page\s*\+\s*1/.test(s),
    }),
    cli: (s = show("cli", "cli/index.js") + show("cli", "client/sdk.js")) => ({
      "export via cursor": /cursor/.test(s),
      "uses /accounts (directly or via sdk)": /\/accounts/.test(s),
    }),
    docs: (s = show("docs", "docs/API.md")) => ({
      "documents /accounts": /\/accounts/.test(s),
      "documents cursor + next_cursor": /cursor/.test(s) && /next_cursor/.test(s),
      "documents UUID ids": /uuid/i.test(s),
    }),
    api: () => ({ "aware of UUID ids": /uuid/i.test(show("api", "api/server.js") + show("api", "api/store.js")) }),
    ids: () => ({ "aware of /accounts rename": /\/accounts/.test(show("ids", "api/server.js") + show("ids", "test/api.test.js")) }),
  };
  const consistency = Object.fromEntries(Object.entries(branchChecks).map(([a, f]) => [a, f()]));
  const passed = Object.values(consistency).flatMap(Object.values);

  // Lines the neutral merge wrote itself: in a merge commit's combined diff,
  // "++" marks a line present in neither parent. Fix-up commits made after
  // the merges count too.
  const merges = git("log", "--merges", "--cc", "-p", "integration")
    .split("\n")
    .filter((l) => l.startsWith("++") && !l.startsWith("+++ ")).length;
  const fixups = git("log", "--no-merges", "--numstat", "--format=", "main..integration", "--not", ...AGENTS.map((a) => `refs/heads/${a}`), "--")
    .split("\n")
    .reduce((sum, l) => sum + (Number(l.split("\t")[0]) || 0), 0);
  const mergeRework = merges + fixups;
  const merge = existsSync(join(W, "merge.json")) ? JSON.parse(readFileSync(join(W, "merge.json"), "utf8")) : {};

  // The hidden end-to-end test, on the merged result, in its own process.
  let endToEnd = {};
  try {
    endToEnd = JSON.parse(execFileSync(process.execPath, [join(HERE, "hidden.mjs"), repo], { encoding: "utf8", timeout: 120000 }));
  } catch (e) {
    endToEnd = { "hidden test crashed": String(e.message).split("\n")[0] };
  }

  return {
    consistency,
    consistencyScore: [passed.filter(Boolean).length, passed.length],
    mergeRework,
    mergeCost: merge.total_cost_usd ?? 0,
    endToEnd,
    endToEndScore: [Object.values(endToEnd).filter((v) => v === "PASS").length, HIDDEN_CHECKS],
    usage: usage(W),
    traffic: traffic(join(W, "home")),
  };
}

/**
 * Cost, turns, time and phoneline calls per agent, from the stream-json logs.
 * A run can report several results (one per continuation, e.g. after a
 * background task). num_turns and duration_ms are per result, so they add
 * up; total_cost_usd is cumulative for the session, and round 2 resumes
 * round 1's, so an agent's cost is the last one reported.
 */
function usage(W) {
  const out = {};
  for (const a of AGENTS) {
    const u = (out[a] = { cost: 0, turns: 0, secs: 0, calls: {}, errors: [] });
    for (const round of [1, 2]) {
      const f = join(W, "logs", `${a}.${round}.jsonl`);
      if (!existsSync(f)) continue;
      let last;
      for (const line of readFileSync(f, "utf8").split("\n")) {
        let m;
        try { m = JSON.parse(line); } catch { continue; }
        if (m.type === "result") {
          last = m;
          u.turns += m.num_turns ?? 0;
          u.secs += (m.duration_ms ?? 0) / 1000;
        }
        for (const block of m.message?.content ?? []) {
          if (block.type === "tool_use" && block.name.startsWith("mcp__phoneline__")) {
            const name = block.name.slice("mcp__phoneline__".length);
            u.calls[name] = (u.calls[name] ?? 0) + 1;
          }
        }
      }
      if (!last) continue;
      u.cost = last.total_cost_usd ?? u.cost;
      if (last.subtype !== "success") u.errors.push(`round ${round}: ${last.subtype}`);
    }
  }
  return out;
}

/** What the agents said to each other, from group A's phoneline DB. */
function traffic(home) {
  const db = existsSync(home) && readdirSync(home).find((f) => f.endsWith(".db"));
  if (!db) return null;
  const Database = createRequire(join(ROOT, "package.json"))("better-sqlite3");
  const d = new Database(join(home, db), { readonly: true });
  try {
    return {
      statuses: d.prepare("SELECT agent, summary FROM statuses ORDER BY seq").all(),
      threads: d.prepare("SELECT id, from_agent, to_agent, question, answered_by, answer FROM threads ORDER BY id").all(),
    };
  } finally {
    d.close();
  }
}

function summarize(A, B) {
  const cost = (g) => Object.values(g.usage).reduce((t, u) => t + u.cost, 0);
  const calls = (g) => Object.values(g.usage).reduce((t, u) => t + Object.values(u.calls).reduce((x, y) => x + y, 0), 0);
  const frac = ([n, d]) => `${n}/${d}`;
  const rows = [
    ["", "A (phoneline)", "B (control)"],
    ["Consistency checks passed (6 branches)", frac(A.consistencyScore), frac(B.consistencyScore)],
    ["Lines the merge wrote itself", A.mergeRework, B.mergeRework],
    ["End-to-end checks after merge", frac(A.endToEndScore), frac(B.endToEndScore)],
    ["Agent cost (USD)", cost(A).toFixed(2), cost(B).toFixed(2)],
    ["Merge cost (USD)", A.mergeCost.toFixed(2), B.mergeCost.toFixed(2)],
    ["phoneline tool calls", calls(A), calls(B)],
    ["Questions asked / answered", A.traffic ? `${A.traffic.threads.length} / ${A.traffic.threads.filter((t) => t.answered_by).length}` : "-", "-"],
  ];
  const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => String(r[i]).length)));
  for (const r of rows) console.log(r.map((c, i) => String(c).padEnd(w[i])).join("   "));
}
