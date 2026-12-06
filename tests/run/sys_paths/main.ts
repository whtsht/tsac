// currentDirectory, dirOfModule, args and printErr
import { args, currentDirectory, dirOfModule, print, printErr } from "../../../src/sys.ts";

print(currentDirectory());
print(dirOfModule());
const a = args();
console.log(a.length);
a.push("x");
console.log(args().length);
console.log("before printErr");
printErr("to stderr");
