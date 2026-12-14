class Failure {}

function run(): void {
  try {
    console.log("body");
    throw new Failure();
  } finally {
    console.log("finally");
  }
}

try {
  run();
} finally {
  console.log("outer finally");
}
console.log("not reached");
