// A file without execute permission: PermissionDenied
import { runCommand } from "../../../src/sys.ts";

runCommand("./tests/run/sys_files/data.txt", []);
