import { describe, expect, it } from "vitest";
import { type StatusView, renderStatus } from "./status.js";
import { styleFor } from "./welcome.js";

const plain = styleFor(false);

describe("renderStatus", () => {
  const now = 1_000_000_000;
  const view: StatusView = {
    version: "1.2.3",
    setUp: true,
    state: "on",
    repo: "app",
    dbPath: "/home/me/.phoneline/app-1a2b3c4d.db",
    me: "ui",
    source: "git branch",
    agents: [
      { name: "api", registered_at: 0, last_seen_at: now - 120_000, server_pid: null },
      { name: "docs", registered_at: 0, last_seen_at: now - 3 * 3600_000, server_pid: null },
      { name: "ui", registered_at: 0, last_seen_at: now, server_pid: null },
    ],
    statuses: [
      { agent: "api", summary: "Renamed /users\nto /accounts", updated_at: now - 300_000, seq: 2 },
      { agent: "ui", summary: "fixing the users page", updated_at: now - 60_000, seq: 3 },
    ],
    open: [
      {
        id: 4, from_agent: "ui", to_agent: "api", question: "Does ?page= still work?", answer: null,
        answered_by: null, created_at: now - 30_000, answered_at: null, seq: 4,
      },
    ],
  };

  it("shows who you are, who's on the line, and open questions", () => {
    const out = renderStatus(view, now, plain);
    expect(out).toContain("☎  phoneline v1.2.3  on");
    expect(out).toContain("You    ui (from git branch)");
    expect(out).toMatch(/ui\s+1m {2}fixing the users page\n\s+api\s+5m {2}Renamed \/users to \/accounts\n\s+docs\s+3h {2}\(no status\)/);
    expect(out).toContain("#4 ui → api, now  Does ?page= still work?");
    expect(out).toContain("phoneline join <name>");
  });

  it("points a new user at setup", () => {
    const out = renderStatus({ ...view, setUp: false }, now, plain);
    expect(out).toContain("not set up");
    expect(out).toContain("Run phoneline on");
    expect(out).not.toContain("On the line");
  });

  it("says so when nobody is on the line yet", () => {
    expect(renderStatus({ ...view, agents: [], statuses: [], open: [] }, now, plain)).toContain("Nobody yet.");
  });
});
