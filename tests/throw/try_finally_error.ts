function check(n: number): number {
  if (n > 2) throw new Error("n is too large: " + n);
  return n;
}

let checked = 0;
try {
  for (let i = 0; i < 5; i++) checked += check(i);
} finally {
  console.log("checked", checked);
}
