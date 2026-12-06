#!/usr/bin/env node
import { isSetUp, runInit, runUninstall } from "./init.js";
import { runJoin } from "./join.js";
import { VERSION, startStdioServer } from "./server.js";
import { renderStatus, statusView } from "./status.js";
import { runOff, runOn } from "./toggle.js";
import { defaultCommand, styleFor, welcome } from "./welcome.js";

const USAGE = `Usage: phoneline [command]

Commands:
  status            Show who's on the line in this repo (default in a terminal, once set up)
  join <name>       Start Claude Code here as agent <name>; extra options go to claude
  on [--repo]       Turn phoneline on, everywhere or just for this repo; sets it up if needed
  off [--repo]      Turn it off, everywhere or just for this repo; open sessions follow
  init              Register phoneline with Claude Code (re-run after a Node upgrade)
  uninstall         Remove phoneline from Claude Code; keeps ~/.phoneline
  welcome           Show the quick tour
  serve             Run the MCP server over stdio (default when not in a terminal)`;

async function main(argv: string[]): Promise<void> {
  const [command = defaultCommand(!!process.stdin.isTTY, isSetUp()), ...rest] = argv;
  const repoOnly = rest.includes("--repo");

  switch (command) {
    case "serve":
      await startStdioServer();
      break;
    case "status":
      console.log(renderStatus(statusView(VERSION), Date.now(), styleFor(!!process.stdout.isTTY)));
      break;
    case "join":
      process.exitCode = await runJoin(rest);
      break;
    case "on":
      process.exitCode = runOn(repoOnly);
      break;
    case "off":
      process.exitCode = runOff(repoOnly);
      break;
    case "init":
      process.exitCode = runInit();
      break;
    case "uninstall":
      process.exitCode = runUninstall();
      break;
    case "welcome":
      console.log(`${welcome(VERSION, styleFor(!!process.stdout.isTTY))}\n${USAGE}\n`);
      break;
    case "help":
    case "-h":
    case "--help":
      console.log(USAGE);
      break;
    case "-v":
    case "--version":
      console.log(VERSION);
      break;
    default:
      console.error(`Unknown command: ${command}\n\n${USAGE}`);
      process.exitCode = 1;
  }
}

main(process.argv.slice(2)).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
