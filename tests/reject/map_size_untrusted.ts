// error: reading 'size' narrowed to '0' is not supported here
// tsc: accept
const m = new Map<string, number>();
if (m.size === 0) {
  m.set("a", 1);
  const n: number = m.size;
  console.log(n);
}
