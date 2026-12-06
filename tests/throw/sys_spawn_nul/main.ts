// An argument containing NUL: TypeError
import { runCommand } from "../../../src/sys.ts";

runCommand("sh", ["a\u0000b"]);
