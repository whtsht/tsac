function kind(e: unknown): string {
  if (e instanceof TypeError) return "TypeError " + (e instanceof Error);
  if (e instanceof RangeError) return "RangeError " + (e instanceof Error);
  if (e instanceof SyntaxError) return "SyntaxError " + (e instanceof Error);
  if (e instanceof URIError) return "URIError " + (e instanceof Error);
  if (e instanceof Error) return "Error";
  return "other";
}
function show(f: () => unknown): void {
  try {
    f();
  } catch (e) {
    const err = e as Error;
    console.log("caught", kind(e), err.name, err.message, err.toString());
  }
}
show(() => decodeURIComponent("%"));
show(() => "ab".repeat(-1));
try {
  new RegExp("(");
} catch (e) {
  console.log("regexp", kind(e), (e as Error).name);
}
show(() => {
  throw new TypeError("Value is not JSON serializable");
});
show(() => {
  throw RangeError("called");
});
const t = new TypeError("t");
console.log("t", t instanceof RangeError, t instanceof TypeError, t instanceof Error, t.name, t.toString());
console.log("r", new RangeError().toString(), new URIError("u").name);
class MyError extends TypeError {}
console.log("my", new MyError("m").name, new MyError("m") instanceof TypeError);
