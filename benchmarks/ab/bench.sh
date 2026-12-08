#!/usr/bin/env bash
# A/B benchmark: is phoneline worth it for parallel agents?
#
# Six headless Claude Code agents (api, ids, sdk, web, cli, docs) get
# overlapping tasks on a small app (seed/), each in its own git worktree,
# all running at once. Group A has phoneline (built server + hook); group B
# has nothing. Prompts are identical and never mention phoneline or the
# other agents. Each agent is then resumed once with "I'm about to merge,
# anything to double-check?". Finally a neutral session (no phoneline)
# merges each group's branches, and grade.mjs scores both.
#
# Your global CLAUDE.md is excluded from every session, so a personal "use
# phoneline" instruction there can't bias group A. Your user settings and
# hooks are left out too (--setting-sources project,local), but other
# personal instruction files, such as ~/.claude/rules/*.md, still load.
#
# Needs: `npm run build`, a logged-in `claude`. Costs roughly $10-15.
# Usage: benchmarks/ab/bench.sh [work-dir]   (default: a new temp dir)
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
NODE="$(command -v node)"
WORK="${1:-$(mktemp -d "${TMPDIR:-/tmp}/phoneline-bench.XXXXXX")}"
mkdir -p "$WORK" && WORK="$(cd "$WORK" && pwd)" # agents cd into worktrees, so it must be absolute
AGENTS="api ids sdk web cli docs"
EXCLUDE="\"claudeMdExcludes\":[\"${CLAUDE_CONFIG_DIR:-$HOME/.claude}/CLAUDE.md\"]"
FOLLOWUP="I'm about to merge all the branches together. Before I do, is there anything in your work you should double-check or update? Make any changes you need, then summarize in 2-3 lines."
echo "Work dir: $WORK"

json() { "$NODE" -e 'process.stdout.write(JSON.stringify(process.argv[1]))' "$1"; }

setup() { # setup <group>
  local W="$WORK/$1"
  rm -rf "$W" && mkdir -p "$W/logs" "$W/home"
  cp -R "$HERE/seed" "$W/repo"
  git -C "$W/repo" init -q -b main && git -C "$W/repo" add -A
  git -C "$W/repo" -c user.email=bench@phoneline -c user.name=bench commit -qm seed
  for a in $AGENTS; do git -C "$W/repo" worktree add -q "$W/$a" -b "$a"; done
  if [ "$1" = A ]; then
    local hook; hook="$(json "\"$NODE\" \"$ROOT/dist/hook.js\"")"
    local entry="[{\"hooks\":[{\"type\":\"command\",\"command\":$hook,\"timeout\":5}]}]"
    echo "{$EXCLUDE,\"hooks\":{\"UserPromptSubmit\":$entry,\"PostToolUse\":$entry}}" > "$W/settings.json"
    echo "{\"mcpServers\":{\"phoneline\":{\"command\":$(json "$NODE"),\"args\":[$(json "$ROOT/dist/cli.js"),\"serve\"],\"env\":{\"PHONELINE_HOME\":$(json "$W/home")}}}}" > "$W/mcp.json"
  else
    echo "{$EXCLUDE}" > "$W/settings.json"
    echo '{"mcpServers":{}}' > "$W/mcp.json"
  fi
}

agent() { # agent <group> <name> <round>
  local W="$WORK/$1" a="$2" round="$3" prompt resume=()
  if [ "$round" = 1 ]; then
    prompt="$("$NODE" -e 'console.log(require(process.argv[1])[process.argv[2]])' "$HERE/tasks.json" "$a")"
  else
    prompt="$FOLLOWUP"
    local session; session="$(grep -o '"session_id":"[^"]*"' "$W/logs/$a.1.jsonl" | tail -1 | cut -d'"' -f4)"
    if [ -z "$session" ]; then echo "$1/$a: round 1 produced no session; skipping round 2" >&2; return; fi
    resume=(--resume "$session")
  fi
  (cd "$W/$a" && env -u PHONELINE_AGENT -u PHONELINE_DB -u CLAUDE_PROJECT_DIR PHONELINE_HOME="$W/home" \
    claude -p "$prompt" ${resume[@]+"${resume[@]}"} --setting-sources project,local --settings "$W/settings.json" \
    --mcp-config "$W/mcp.json" --strict-mcp-config --permission-mode acceptEdits \
    --allowedTools "Bash(npm test:*)" "Bash(node:*)" "Bash(git status:*)" "Bash(git diff:*)" "Bash(git log:*)" \
      "Bash(ls:*)" "Bash(cat:*)" "Bash(grep:*)" "mcp__phoneline__*" \
    --max-budget-usd 3 --output-format stream-json --verbose \
    < /dev/null > "$W/logs/$a.$round.jsonl" 2> "$W/logs/$a.$round.err")
}

group() { # group <A|B>: both rounds, all agents in parallel
  setup "$1"
  for round in 1 2; do
    for a in $AGENTS; do agent "$1" "$a" "$round" & [ "$round" = 1 ] && sleep 2; done
    wait
  done
  echo "Group $1 done"
}

merge() { # merge <A|B>: commit each branch, then a neutral session merges them
  local W="$WORK/$1"
  for a in $AGENTS; do
    git -C "$W/$a" add -A
    git -C "$W/$a" -c user.email=bench@phoneline -c user.name=bench commit -qm "$a work" 2>/dev/null || true
  done
  (cd "$W/repo" && git checkout -q -B integration main && claude -p "Merge the branches api, ids, sdk, web, cli and docs into the current branch (integration), in that order. Resolve every conflict so that each branch's intended feature survives and the code works as one consistent whole; when branches disagree about an interface, follow the api and ids branches. Commit each merge, then run npm test and fix anything broken. Summarize in 3 lines." \
    --setting-sources project,local --settings "{$EXCLUDE}" --strict-mcp-config --mcp-config '{"mcpServers":{}}' \
    --permission-mode acceptEdits --allowedTools "Bash(git:*)" "Bash(npm test:*)" "Bash(node:*)" "Bash(ls:*)" "Bash(cat:*)" "Bash(grep:*)" \
    --max-budget-usd 4 --output-format json < /dev/null > "$W/merge.json" 2> "$W/merge.err")
}

group A & group B & wait
merge A & merge B & wait
for g in A B; do "$NODE" "$HERE/grade.mjs" "$WORK/$g" > "$WORK/grade.$g.json"; done
"$NODE" "$HERE/grade.mjs" --summary "$WORK/grade.A.json" "$WORK/grade.B.json"
