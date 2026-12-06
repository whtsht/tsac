// error: the intrinsic function 'runCommand' requires CommandResult to be { code: number; stdout: string; stderr: string }
// tsc: accept
interface CommandResult {
  code: number | string;
  stdout: string;
  stderr: string;
}

// @tsac-intrinsic
function runCommand(cmd: string, cmdArgs: string[]): CommandResult {
  const out = new Deno.Command(cmd, { args: cmdArgs }).outputSync();
  const dec = new TextDecoder();
  return {
    code: out.code,
    stdout: dec.decode(out.stdout),
    stderr: dec.decode(out.stderr),
  };
}
console.log(runCommand("true", []).stdout);
