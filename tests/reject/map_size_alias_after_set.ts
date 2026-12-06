// error: Type 'number' is not assignable to type '0'.
// set changes m.size after the condition, so the aliased condition does not narrow m.size (tsc's
// isConstantReference accepts the readonly size of a constant Map, and tsc gives m.size the type 0)
const m = new Map<string, number>();
const empty = m.size === 0;
m.set("a", 1);
if (empty) {
  const z: 0 = m.size;
  console.log(z);
}
