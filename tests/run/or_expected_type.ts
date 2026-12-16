interface Box {
  items: number[] | undefined;
}

function total(xs: number[] | undefined): number {
  const out: number[] = [];
  out.push(...(xs || []));
  out.push(...(xs ?? []));
  return out.length;
}

function pick(b: Box): number[] {
  return b.items || [];
}

function first(a: string[] | undefined, b: string[] | undefined): string[] {
  const merged: string[] = a || b || [];
  return merged;
}

console.log(total(undefined), total([1, 2]));
console.log(pick({ items: undefined }).length, pick({ items: [4] }).length);
console.log(
  first(undefined, undefined).length,
  first(["a"], undefined).length,
  first(undefined, ["b", "c"]).length,
);
function inferred(z: string[] | undefined): number {
  const w = z || [];
  return w.length;
}
console.log(inferred(undefined), inferred(["q"]));
