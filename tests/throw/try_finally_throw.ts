class Failure {}

try {
  console.log("body");
  throw new Failure();
} finally {
  console.log("finally");
  throw new Error("from finally");
}
