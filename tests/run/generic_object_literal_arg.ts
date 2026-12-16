// An argument that no type argument is inferred from is checked against its parameter type with the inferred
// type arguments substituted.
function orElse<T>(x: T, o: { v: T | null }): T {
  return o.v === null ? x : o.v;
}

console.log(orElse(1, { v: null }));

type Ctx = { path: string };

function on<E>(env: E, opts: { path: string; handler: (c: Ctx, e: E) => string }): string {
  return opts.handler({ path: opts.path }, env);
}

console.log(on(1, { path: "/x", handler: (c, e) => c.path }));

function count<T>(x: T, o: { v: T[] }): number {
  return o.v.length;
}

console.log(count(1, { v: [] }));

function firstOrElse<T>(x: T, os: { v: T | null }[]): T {
  const o = os[0];
  return o === undefined || o.v === null ? x : o.v;
}

console.log(firstOrElse(2, [{ v: null }]));
