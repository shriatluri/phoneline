// Editing ~/.claude/settings.json, which holds the user's own settings
// alongside ours. Only phoneline's hook entries are ever added or removed;
// everything else is passed through untouched.

/** The events phoneline's hook runs on: before each prompt, and after each tool call (all tools). */
export const HOOK_EVENTS = ["UserPromptSubmit", "PostToolUse"] as const;
export const HOOK_TIMEOUT_S = 5;

interface HookEntry {
  type?: string;
  command?: string;
  [key: string]: unknown;
}

interface HookGroup {
  matcher?: string;
  hooks?: HookEntry[];
  [key: string]: unknown;
}

export type Settings = Record<string, unknown> & { hooks?: Record<string, HookGroup[] | unknown> };

/** The hook command: absolute node and entry paths, quoted for spaces. */
export function hookCommand(nodePath: string, hookPath: string): string {
  return `"${nodePath}" "${hookPath}"`;
}

/**
 * Whether a hook entry is one phoneline wrote: any command running this
 * install's `hookPath`, or a phoneline hook.js from another install location.
 */
export function isPhonelineHook(entry: HookEntry, hookPath?: string): boolean {
  if (typeof entry.command !== "string") return false;
  if (hookPath && entry.command.includes(hookPath)) return true;
  return /phoneline/.test(entry.command) && /hook\.js/.test(entry.command);
}

/** Remove phoneline's hook entries from every event, dropping any group they leave empty. */
export function withoutHook(settings: Settings, hookPath?: string): { settings: Settings; removed: number } {
  if (!settings.hooks) return { settings, removed: 0 };
  let removed = 0;
  const hooks = { ...settings.hooks };

  // Only the events phoneline writes to, so a user's own hook elsewhere that
  // happens to match isPhonelineHook's fallback is never touched.
  for (const event of HOOK_EVENTS) {
    const groups = hooks[event];
    if (!Array.isArray(groups)) continue;
    const kept: HookGroup[] = [];
    for (const group of groups as HookGroup[]) {
      if (!Array.isArray(group?.hooks)) {
        kept.push(group);
        continue;
      }
      const entries = group.hooks.filter((h) => !isPhonelineHook(h, hookPath));
      removed += group.hooks.length - entries.length;
      if (entries.length > 0 || group.hooks.length === 0) kept.push({ ...group, hooks: entries });
    }
    if (kept.length > 0) hooks[event] = kept;
    else delete hooks[event];
  }

  if (removed === 0) return { settings, removed };
  const next: Settings = { ...settings, hooks };
  if (Object.keys(hooks).length === 0) delete next.hooks;
  return { settings: next, removed };
}

/** Whether phoneline's hook is registered for every event it needs. */
export function hasHook(settings: Settings, hookPath?: string): boolean {
  return HOOK_EVENTS.every((event) => {
    const groups = settings.hooks?.[event];
    return (
      Array.isArray(groups) &&
      (groups as HookGroup[]).some((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => isPhonelineHook(h, hookPath)))
    );
  });
}

/** Add phoneline's hook to each event, replacing any earlier one, so re-running never duplicates it. */
export function withHook(settings: Settings, command: string, hookPath?: string): Settings {
  const base = withoutHook(settings, hookPath).settings;
  const hooks = { ...base.hooks };
  for (const event of HOOK_EVENTS) {
    const groups = Array.isArray(hooks[event]) ? (hooks[event] as HookGroup[]) : [];
    hooks[event] = [...groups, { hooks: [{ type: "command", command, timeout: HOOK_TIMEOUT_S }] }];
  }
  return { ...base, hooks };
}
