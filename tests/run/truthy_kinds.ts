// ToBoolean of tagged values whose types allow only some tags; the generated test looks only for those.
class Box {
  n: number;
  constructor(n: number) {
    this.n = n;
  }
}

function boolOrUndef(x: boolean | undefined): string {
  return x ? "T" : "F";
}
function numOrBox(x: number | Box | undefined): string {
  return x ? "T" : "F";
}
function strOrBool(x: string | boolean): string {
  return !x ? "F" : "T";
}
function arrOrNum(x: number[] | number | null): string {
  return x ? "T" : "F";
}
function fnOrNum(x: (() => number) | number): string {
  return x ? "T" : "F";
}
function mapOrStr(x: Map<string, number> | string | undefined): string {
  return x ? "T" : "F";
}
function nothing(x: null | undefined): string {
  return x ? "T" : "F";
}

console.log("bool", boolOrUndef(true), boolOrUndef(false), boolOrUndef(undefined));
console.log(
  "num",
  numOrBox(0),
  numOrBox(-0),
  numOrBox(0 / 0),
  numOrBox(2),
  numOrBox(new Box(0)),
  numOrBox(undefined),
);
console.log("str", strOrBool(""), strOrBool("x"), strOrBool(true), strOrBool(false));
console.log("arr", arrOrNum([]), arrOrNum(0), arrOrNum(3), arrOrNum(null));
console.log("fn", fnOrNum(() => 0), fnOrNum(0), fnOrNum(1));
console.log("map", mapOrStr(new Map<string, number>()), mapOrStr(""), mapOrStr("k"), mapOrStr(undefined));
console.log("none", nothing(null), nothing(undefined));

// The left operand of && and || decides the value
const flags: (boolean | undefined)[] = [true, undefined, false];
const nums: (number | undefined)[] = [5, 0, undefined];
const both = flags[0] && flags[2];
const either = nums[1] || nums[0];
const none = flags[1] && flags[0];
console.log(both, either, none, nums[2] || "fallback", flags[1] || nums[1]);
