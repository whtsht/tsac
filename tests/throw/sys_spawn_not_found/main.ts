import { runCommand } from "../../../src/sys.ts";

console.log("before");
runCommand("zelk-no-such-command", []);
