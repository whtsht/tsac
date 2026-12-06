// runCommand: exit codes, signals, decoding of the output, stdin, arguments
import { print, runCommand } from "../../../src/sys.ts";

function show(cmd: string, args: string[]): void {
  const r = runCommand(cmd, args);
  console.log(r.code);
  print("[" + r.stdout + "]");
  print("[" + r.stderr + "]");
}

show("sh", ["-c", "printf 'out\\n'; printf 'err' >&2; exit 3"]);
show("sh", ["-c", "printf '\\357\\273\\277bom\\377\\303'"]);
show("sh", ["-c", "printf '\\357\\273\\277\\357\\273\\277' >&2"]);
show("sh", ["-c", "kill -9 $$"]);
show("sh", ["-c", "kill -15 $$"]);
show("sh", ["-c", 'read x; echo "read $?: $x"']);
show("/bin/sh", ["-c", 'echo "$0" "$#" "$1"', "zero", "a bé"]);
show("sh", ["-c", 'printf "%s" "$1" | od -An -tx1', "x", "\ud800😀"]);
show("cat", ["/proc/self/cmdline"]);
show("./tests/run/sys_command/../../../tests/run/sys_command/script.sh", ["arg"]);
const big = runCommand("sh", [
  "-c",
  "head -c 300000 /dev/zero | tr '\\0' a; head -c 200000 /dev/zero | tr '\\0' b >&2",
]);
console.log(big.code, big.stdout.length, big.stderr.length);
