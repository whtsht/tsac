// A boolean property whose narrowing tsc keeps after a call is tested as a condition. tsac discards
// the narrowing at the call, so the property has type boolean there.

interface State {
  failed: boolean;
  steps: number;
}

function fail(st: State): void {
  st.failed = true;
}

function step(st: State): boolean {
  st.steps += 1;
  if (st.steps === 3) fail(st);
  return true;
}

function fresh(): State {
  return { failed: false, steps: 0 };
}

// tsc's type of the second st.failed is false; tsac's is boolean, and its value is true
function ifTest(st: State): string {
  if (st.failed) return "a";
  fail(st);
  if (st.failed) return "b";
  return "c";
}
console.log(ifTest(fresh()));

// The false branch reads the property again: the test has just found it false
function elseRead(st: State, doFail: boolean): string {
  if (st.failed) return "a";
  if (doFail) fail(st);
  if (st.failed) return "failed";
  const now: boolean = st.failed;
  return "now " + now;
}
console.log(elseRead(fresh(), true) + " " + elseRead(fresh(), false));

// The loop condition reads st.failed after step(st) on every pass but the first
function loopTest(st: State): number {
  if (st.failed) return -1;
  let passes = 0;
  while (!st.failed && step(st)) passes += 1;
  return passes;
}
console.log(loopTest(fresh()));

// Operands of !, && and || and the condition of a conditional expression
function operands(st: State): string {
  if (st.failed) return "a";
  fail(st);
  const c = st.failed ? "cond" : "-";
  let out = c;
  if (!st.failed) out += " not";
  if (st.steps === 0 && st.failed) out += " and";
  if (st.steps > 0 || (st.failed)) out += " or";
  for (let i = 0; i < 2 && !st.failed; i++) out += " for";
  return out;
}
console.log(operands(fresh()));
