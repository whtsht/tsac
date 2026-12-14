import { runCommand } from "../../../src/sys.ts";

console.log("before");
runCommand("tsac-no-such-command", []);
