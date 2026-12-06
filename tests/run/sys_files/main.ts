// readTextFile and writeTextFile: UTF-8 decoding with U+FFFD, the byte order mark, failures
import { print, readTextFile, writeTextFile } from "../../../src/sys.ts";

function codes(s: string | undefined): string {
  if (s === undefined) return "undefined";
  let out = "";
  for (let i = 0; i < s.length; i++) out += " " + s.charCodeAt(i);
  return out;
}

const dir = "tests/run/sys_files/";
print(codes(readTextFile(dir + "data.txt")));
print(codes(readTextFile(dir + "missing.txt")));
print(codes(readTextFile(dir)));
print(codes(readTextFile("")));
print(codes(readTextFile(dir + "data.txt\u0000")));
const out = "out/tests/sys_files.txt";
console.log(writeTextFile(out, "a\ud800b\udc00😀é\n"));
print(codes(readTextFile(out)));
console.log(writeTextFile(out, ""));
print(codes(readTextFile(out)));
console.log(writeTextFile("out/tests/no-such-dir/x.txt", "x"));
console.log(writeTextFile(dir, "x"));
console.log(writeTextFile("out/tests/sys\u0000files.txt", "x"));
