// Errors that the runtime throws are instances of Error, with the name and message of ECMA-262.
function decode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch (e) {
    if (e instanceof Error) return "Error " + e.message;
    return "other";
  }
}
console.log(decode("%"));
console.log(decode("%41"));

function repeat(n: number): string {
  try {
    return "ab".repeat(n);
  } catch (e) {
    if (e instanceof Error) return e.name + " | " + e.message + " | " + e.toString() + " | " + `${e}`;
    return "other";
  }
}
console.log(repeat(-1));
console.log(repeat(2));
