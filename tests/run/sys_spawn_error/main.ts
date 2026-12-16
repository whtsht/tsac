import { runCommand } from "../../../src/sys.ts";

function show(cmd: string): void {
  try {
    runCommand(cmd, []);
  } catch (e) {
    const native = e instanceof TypeError || e instanceof RangeError || e instanceof SyntaxError ||
      e instanceof URIError;
    console.log(e instanceof Error, native, (e as Error).name);
  }
}

show("zelk-no-such-command");
show("./tests/run/sys_spawn_error/main.ts");
show("./tests/run/sys_spawn_error/main.ts/x");
