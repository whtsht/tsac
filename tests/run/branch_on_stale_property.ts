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

function ifTest(st: State): string {
  if (st.failed) return "a";
  fail(st);
  if (st.failed) return "b";
  return "c";
}
console.log(ifTest(fresh()));

function elseRead(st: State, doFail: boolean): string {
  if (st.failed) return "a";
  if (doFail) fail(st);
  if (st.failed) return "failed";
  const now: boolean = st.failed;
  return "now " + now;
}
console.log(elseRead(fresh(), true) + " " + elseRead(fresh(), false));

function loopTest(st: State): number {
  if (st.failed) return -1;
  let passes = 0;
  while (!st.failed && step(st)) passes += 1;
  return passes;
}
console.log(loopTest(fresh()));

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
