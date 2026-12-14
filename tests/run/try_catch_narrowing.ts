function check(n: number): number {
  if (n > 1) throw new Error("too large");
  return n;
}

function label(n: number): number {
  let name: string | undefined = "start";
  try {
    name = "checked";
    check(n);
    name = "done";
  } catch {
    return name.length;
  }
  return name.length + 100;
}

console.log(label(0));
console.log(label(5));
