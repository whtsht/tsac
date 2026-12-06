// The intrinsic functions write (no newline, in order with console.log, lone surrogates as U+FFFD)
// and nowMicros (a clock that does not go back)

// @tsac-intrinsic
function write(text: string): void {
  Deno.stdout.writeSync(new TextEncoder().encode(text));
}

// @tsac-intrinsic
function nowMicros(): number {
  return performance.now() * 1000;
}

write("a");
write("b\n");
console.log("c");
write("é\ud800!\n");
const t0 = nowMicros();
let x = 0;
for (let i = 0; i < 100000; i++) x += i;
const t1 = nowMicros();
console.log(x, t0 >= 0, t1 >= t0, typeof t1);
