// The type of the left operand of `||` and `??` is a contextual type for the right operand, not a requirement.
function orArray(xs: number[] | undefined): number {
  const v = xs || [1, "a"];
  return v.length;
}

function orObject(o: { a: number } | undefined): number {
  const v = o || { a: 1, b: 2 };
  return v.a;
}

function orOther(o: { a: number } | undefined): number {
  const v = o || { a: "s" };
  return v === o ? 0 : 1;
}

function coalesceArray(xs: number[] | undefined): number {
  const v = xs ?? [1, "a"];
  return v.length;
}

function coalesceObject(o: { a: number } | undefined): number {
  const v = o ?? { a: 1, b: 2 };
  return v.a;
}

console.log(orArray(undefined) + orArray([1]), orObject(undefined) + orObject({ a: 5 }), orOther(undefined));
console.log(
  coalesceArray(undefined) + coalesceArray([1]),
  coalesceObject(undefined) + coalesceObject({ a: 5 }),
);

// An operand that has no type without a contextual type takes the left one.
function nestedArrow(o: { f: (x: number) => number } | undefined): number {
  const a = o ?? { f: (x) => x + 1 };
  const b = o || { f: (x) => x * 2 };
  return a.f(3) + b.f(3);
}

function nestedArray(o: number[][] | undefined, c: boolean): number {
  const a = o ?? [[]];
  const b = o || (c ? [] : [[4]]);
  return a.length + b.length;
}

function newMap(m: Map<string, number> | undefined): number {
  const a = m ?? new Map();
  const b = m || new Map();
  return a.size + b.size;
}

console.log(
  nestedArrow(undefined),
  nestedArray(undefined, true),
  nestedArray(undefined, false),
  newMap(undefined),
);
