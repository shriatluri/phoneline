#!/usr/bin/env node
import { isSetUp, runInit, runUninstall } from "./init.js";
import { runJoin } from "./join.js";
import { VERSION, startStdioServer } from "./server.js";
import { renderStatus, statusView } from "./status.js";
import { runOff, runOn } from "./toggle.js";
import { USAGE, defaultCommand, styleFor, welcome } from "./welcome.js";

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
