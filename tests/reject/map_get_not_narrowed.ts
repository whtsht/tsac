// error: Type 'number | undefined' is not assignable to type 'number'.
// tsc: reject
const m = new Map<string, number>();
if (m.get("a") !== undefined) {
  const x: number = m.get("a");
  console.log(x);
}
