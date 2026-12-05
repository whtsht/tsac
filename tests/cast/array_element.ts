// An array of strings held in unknown is converted to number[]: arrays are checked by element type
const u: unknown = ["a"];
console.log((u as string[]).length);
const n = u as number[];
