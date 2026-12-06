// error: converting a Map to a string is not supported
// tsc: accept
const m = new Map<string, number>();
console.log("" + m);
