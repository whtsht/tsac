// Arrays of `boolean | undefined` and of `number | undefined`, which store their elements as bytes and
// as doubles. Holes, undefined, false, 0, -0 and NaN stay distinct where JavaScript distinguishes them.

function count(a: (number | undefined)[] | (boolean | undefined)[]): number {
  return a.length;
}

const nums = new Array<number | undefined>(3);
nums[1] = 0 / 0;
nums[2] = -0;
nums[4] = undefined;
nums[5] = 1 / 0;
let line = "";
for (const v of nums) {
  line += (v === undefined ? "u" : v !== v ? "NaN" : 1 / v === -1 / 0 ? "-0" : "" + v) + " ";
}
console.log(nums.length, line);

let calls = 0;
nums.forEach(() => {
  calls += 1;
});
console.log("forEach calls", calls, count(nums));

nums[-1] = 7;
nums[0.5] = undefined;
console.log(nums.length, nums[-1], nums[0.5], nums[9]);

const numCopy = nums.slice(0, 3).concat([2.5]);
let copyCalls = 0;
numCopy.forEach(() => {
  copyCalls += 1;
});
console.log(numCopy.length, copyCalls, numCopy[0], numCopy[3]);

nums.push(undefined);
nums.push(42);
console.log(nums.length, nums.pop(), nums.pop(), nums.pop(), nums.length);
nums.fill(undefined, 0, 2);
nums.fill(3, 2);
console.log(nums[0], nums[1], nums[2], nums[4]);
nums.length = 1;
nums.length = 3;
console.log(nums[0], nums[2], nums.length);

const lit: (number | undefined)[] = [1, undefined, 0 / 0];
const third = lit[2];
console.log(lit[0], lit[1], third !== third);

const flags = new Array<boolean | undefined>(3);
flags[0] = false;
flags[2] = true;
flags[4] = undefined;
let text = "";
for (const f of flags) text += f === undefined ? "u" : f ? "t" : "f";
let flagCalls = 0;
flags.forEach((f) => {
  flagCalls += 1;
  text += f === undefined ? "U" : "B";
});
console.log("flags", text, flagCalls, count(flags));

flags[1.5] = true;
console.log(flags[1.5], flags[2.5], flags.pop(), flags.pop(), flags.length);
flags.push(false);
flags.fill(true, 1, 2);
console.log(flags[0], flags[1], flags[2], flags[3]);

let truthy = 0;
const bools: (boolean | undefined)[] = [true, false, undefined, true];
for (let i = 0; i < 5; i += 1) {
  if (bools[i]) truthy += 1;
}
console.log("truthy", truthy);
