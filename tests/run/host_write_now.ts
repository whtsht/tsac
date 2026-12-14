// @zelk-intrinsic
function write(text: string): void {
  Deno.stdout.writeSync(new TextEncoder().encode(text));
}

// @zelk-intrinsic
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
