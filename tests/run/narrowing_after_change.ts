function pushAfterUndefined(a: number[]): void {
  if (a[0] === undefined) {
    a.push(1);
    console.log(a[0]);
  }
}
pushAfterUndefined([]);

function typeofPartial(a: (number | string)[]): number {
  if (typeof a[0] !== "string") {
    const n = a[0];
    return n ?? 0;
  }
  return 0;
}
console.log(typeofPartial([1]));

const a: number[] = [5];
if (a.length === 1) {
  a.push(6);
  const i = a.length;
  if (a[1] !== undefined) {
    console.log(a[i]);
  }
}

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

const sizes2 = new Map<string, number>();
const empty = sizes2.size === 0;
if (empty) {
  sizes2.set("a", 1);
  if (sizes2.size === 1) console.log("one");
}
