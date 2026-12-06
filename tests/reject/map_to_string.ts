// error: converting a Map to a string is not supported
const m = new Map<string, number>();
console.log("" + m);
