// tsc keeps the narrowing of a property, an element, a length or a size after a call that changes it.
// tsac discards the narrowing there, so each read has a type that contains its value.

// The push adds a[0], which was narrowed to undefined
function pushAfterUndefined(a: number[]): void {
  if (a[0] === undefined) {
    a.push(1);
    console.log(a[0]);
  }
}
pushAfterUndefined([]);

// a[0] is narrowed to number | undefined; without a push in between, the narrowing still holds
function typeofPartial(a: (number | string)[]): number {
  if (typeof a[0] !== "string") {
    const n = a[0];
    return n ?? 0;
  }
  return 0;
}
console.log(typeofPartial([1]));

// After the push, a.length is 2: i has type number, not 1, so a[i] is not the narrowed a[1]
const a: number[] = [5];
if (a.length === 1) {
  a.push(6);
  const i = a.length;
  if (a[1] !== undefined) {
    console.log(a[i]);
  }
}

// After the pop or the push, the length is not the compared value, so neither switch is exhaustive
function lengthAfterPop(xs: number[]): number {
  if (xs.length === 1) {
    xs.pop();
    switch (xs.length) {
      case 1:
        return 1;
    }
  }
  return 0;
}
function lengthAfterPush(xs: number[]): number {
  if (xs.length === 0) {
    xs.push(1);
    switch (xs.length) {
      case 0:
        return 0;
    }
  }
  return 1;
}
console.log(lengthAfterPop([5]), lengthAfterPush([]));

const m = new Map<string, number>();
if (m.size === 0) {
  m.set("a", 1);
  const n: number = m.size;
  console.log(n);
}

// fail(st) sets st.failed to true, so ok is false
interface State {
  failed: boolean;
}
function fail(st: State): void {
  st.failed = true;
}
const st: State = { failed: false };
if (!st.failed) {
  fail(st);
  const ok = !st.failed;
  console.log(ok);
}

// setB(b) sets b.k to "b", so the switch is not exhaustive
interface Box {
  k: "a" | "b";
}
function setB(b: Box): void {
  b.k = "b";
}
function discriminantAfterCall(b: Box): number {
  if (b.k === "a") {
    setB(b);
    switch (b.k) {
      case "a":
        return 1;
    }
  }
  return 0;
}
console.log(discriminantAfterCall({ k: "a" }));

// tsc rejects the following comparisons (TS2367: the types have no overlap), since it compares with
// the narrowed type from before the change

function lengthCompare(xs: number[]): void {
  if (xs.length === 0) {
    xs.push(1);
    if (xs.length === 1) console.log("one");
  }
}
lengthCompare([]);

function touch(o: { k: number }): void {
  o.k = 2;
}
function propertyCompare(o: { k: number }): void {
  if (o.k === 1) {
    touch(o);
    if (o.k === 2) console.log("two");
  }
}
propertyCompare({ k: 1 });

const sizes = new Map<string, number>();
if (sizes.size === 0) {
  sizes.set("a", 1);
  if (sizes.size === 1) console.log("one");
}

// tsc applies the aliased condition to sizes2.size, which is readonly
const sizes2 = new Map<string, number>();
const empty = sizes2.size === 0;
if (empty) {
  sizes2.set("a", 1);
  if (sizes2.size === 1) console.log("one");
}
