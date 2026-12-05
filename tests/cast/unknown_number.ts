// A value of type unknown that holds a string is converted to number
const u: unknown = "text";
console.log("before");
const n = u as number;
