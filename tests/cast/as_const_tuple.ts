// An `as const` array literal is a readonly tuple, which no mutable array type accepts.
const ONES = [1, 1] as const;
const value: unknown = ONES;
console.log(ONES.length);
const ones = value as 1[];
