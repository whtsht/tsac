function repeat(n: number): string {
  try {
    return "ab".repeat(n);
  } finally {
    console.log("finally", n);
  }
}

console.log(repeat(2));
try {
  repeat(-1);
} catch (e) {
  console.log("caught", typeof e);
  throw e;
}
