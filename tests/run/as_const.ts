// `as const` keeps the literal types of the literals in its operand, so they are assignable to literal types.
type Method = "get" | "post" | "put";
type Phase = 1 | 2 | 3;

const METHOD_ALL = "ALL" as const;
const METHODS = ["get", "post", "put"] as const;
const PHASES = { Stringify: 1, BeforeStream: 2, Stream: 3 } as const;
const NESTED = { list: ["get", "post"], sign: -1, ok: true } as const;

function upper(m: Method): string {
  return m === "get" ? "GET" : m === "post" ? "POST" : "PUT";
}

function phaseName(p: Phase): string {
  return p === 1 ? "stringify" : p === 2 ? "before stream" : "stream";
}

const all: "ALL" | "GET" = METHOD_ALL;
console.log(all);
for (const m of METHODS) console.log(upper(m));
console.log(METHODS.length);
console.log(phaseName(PHASES.Stringify));
console.log(phaseName(PHASES.Stream));
for (const m of NESTED.list) console.log(upper(m));
const sign: -1 | 1 = NESTED.sign;
const ok: true = NESTED.ok;
console.log(sign, ok);
let current: Phase = PHASES.BeforeStream;
console.log(phaseName(current));
current = PHASES.Stream;
console.log(phaseName(current));

// An array literal gives a tuple: each position keeps its literal type, and spread reads its elements.
const second: "post" = METHODS[1];
console.log(second);
const withAll = [...METHODS, METHOD_ALL];
console.log(withAll.length);
