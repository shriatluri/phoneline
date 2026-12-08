import { formatAge } from "./format.js";
import { type NameSource, agentIdentity } from "./identity.js";
import { type InitOptions, isSetUp } from "./init.js";
import { readState } from "./state.js";
import { type Agent, type Status, type Thread, currentRepo, openStore } from "./store.js";
import { describeState } from "./toggle.js";
import type { Style } from "./welcome.js";

// `phoneline status`: the line as a person sees it. Unlike the board tool,
// nothing here is wrapped as peer data, since it goes to a terminal.

export interface StatusView {
  version: string;
  setUp: boolean;
  state: string;
  repo: string;
  dbPath: string;
  me: string;
  source: NameSource;
  agents: Agent[];
  statuses: Status[];
  open: Thread[];
}

/** The `phoneline status` screen: what's on, who you are here, and who else is on the line. */
export function renderStatus(v: StatusView, now: number, s: Style): string {
  const out = [
    "",
    `  ${s.bold("☎  phoneline")} ${s.dim(`v${v.version}`)}  ${v.setUp ? v.state : "not set up"}`,
    "",
    `  Repo   ${v.repo} ${s.dim(v.dbPath)}`,
    `  You    ${s.accent(v.me)} ${s.dim(`(from ${v.source})`)}`,
  ];
  if (!v.setUp) {
    out.push("", `  Run ${s.accent("phoneline on")} to set it up for Claude Code.`, "");
    return out.join("\n");
  }

  const byAgent = new Map(v.statuses.map((st) => [st.agent, st]));
  const lastActive = (a: Agent) => byAgent.get(a.name)?.updated_at ?? a.last_seen_at;
  const agents = [...v.agents].sort((a, b) => lastActive(b) - lastActive(a));
  out.push("", `  ${s.bold("On the line")}`);
  if (agents.length === 0) {
    out.push(`  ${s.dim("Nobody yet. Agents appear here once they post a status or ask something.")}`);
  } else {
    const pad = Math.max(...agents.map((a) => a.name.length)) + 2;
    for (const a of agents) {
      const st = byAgent.get(a.name);
      const age = formatAge(now - lastActive(a)).padStart(4);
      const name = a.name === v.me ? s.accent(a.name.padEnd(pad)) : a.name.padEnd(pad);
      out.push(`  ${name}${s.dim(age)}  ${st ? oneLine(st.summary) : s.dim("(no status)")}`);
    }
  }

  if (v.open.length > 0) {
    out.push("", `  ${s.bold("Open questions")}`);
    for (const t of v.open) {
      const route = `${t.from_agent} → ${t.to_agent ?? "anyone"}`;
      out.push(`  #${t.id} ${s.dim(`${route}, ${formatAge(now - t.created_at)}`)}  ${oneLine(t.question)}`);
    }
  }

  out.push(
    "",
    `  ${s.dim("Another agent here:")} ${s.accent("phoneline join <name>")}   ${s.dim("Pause:")} ${s.accent("phoneline off")}`,
    "",
  );
  return out.join("\n");
}

function oneLine(text: string, max = 100): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/** Gather everything `phoneline status` shows, for the current directory. */
export function statusView(version: string, opts: InitOptions = {}, repo = currentRepo()): StatusView {
  const { name: me, source } = agentIdentity(process.cwd());
  const store = openStore(repo.dbPath);
  try {
    return {
      version,
      setUp: isSetUp(opts),
      state: describeState(readState(), repo),
      repo: repo.name,
      dbPath: repo.dbPath,
      me,
      source,
      agents: store?.getAgents() ?? [],
      statuses: store?.getStatuses() ?? [],
      open: store?.getThreads({ openOnly: true }) ?? [],
    };
  } finally {
    store?.close();
  }
}
