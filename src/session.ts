import type { Store } from "./store.js";

// One MCP server process's presence on the line: which agent it is acting
// as, and which questions it asked. The name is resolved on every call, so
// it follows a branch switch; this class keeps that from losing anything.

export function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // signal 0 checks existence without sending anything
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"; // exists, owned by someone else
  }
}

export interface SessionOptions {
  /** Who "me" is right now. */
  agent: () => string;
  pid: number;
  isAlive?: (pid: number) => boolean;
  now?: () => number;
}

export class Session {
  private lastName: string | undefined;
  private readonly questions: number[] = [];
  private readonly agent: () => string;
  private readonly pid: number;
  private readonly isAlive: (pid: number) => boolean;
  private readonly now: () => number;

  constructor({ agent, pid, isAlive = processIsAlive, now = Date.now }: SessionOptions) {
    this.agent = agent;
    this.pid = pid;
    this.isAlive = isAlive;
    this.now = now;
  }

  /**
   * The current name. When it changed since the last call (a branch switch),
   * carry our status, read position and questions over to the new one, so
   * our own old status doesn't come back as a peer's and answers still reach
   * us. renameAgent only moves anything if this process was the old name's
   * last owner, and checks that in the same transaction.
   */
  whoAmI(s: Store | undefined): string {
    const me = this.agent();
    const last = this.lastName;
    if (s && last !== undefined && last !== me) {
      s.renameAgent(last, me, { pid: this.pid, threadIds: this.questions, now: this.now() });
    }
    this.lastName = me;
    return me;
  }

  /**
   * Record this process as `me`. Returns the pid of another live process that
   * acted as `me` since our last call, if any: two sessions sharing one name
   * share one cursor, so one can consume the other's unread items.
   */
  claim(s: Store, me: string, at: number): number | undefined {
    const prev = s.getAgent(me)?.server_pid;
    s.registerAgent(me, at, this.pid);
    return prev != null && prev !== this.pid && this.isAlive(prev) ? prev : undefined;
  }

  /** Remember a question this process asked, so a rename carries it over. */
  recordQuestion(threadId: number): void {
    this.questions.push(threadId);
  }
}
