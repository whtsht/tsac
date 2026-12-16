// In a generic call with a tuple spread, the arguments in front of the spread and after it are checked against
// their parameter types instantiated with the inferred type arguments, in the order they are evaluated.
function orElse<T>(o: { v: T | null }, b: T, c: T): string {
  return "" + (o.v === null ? b : o.v) + c;
}

function count<T>(o: { v: T[] }, a: T, b: T): number {
  return o.v.length;
}

function show<T>(a: T, b: number, c: string, d: { w: T | null }): string {
  return "" + a + b + c + (d.w === null ? "n" : "" + d.w);
}

function main(): void {
  const t: [number, number] = [1, 2];
  console.log(orElse({ v: null }, ...t));
  console.log(count({ v: [] }, ...t));
  const log: string[] = [];
  const mark = (n: number): number => {
    log.push("a");
    return n;
  };
  const tup = (): [number, string] => {
    log.push("t");
    return [3, "s"];
  };
  console.log(show(mark(7), ...tup(), { w: null }));
  console.log(log.join(""));
  let x: string | number = "a";
  console.log(show(x = 5, ...tup(), { w: x }));
  let y: string | number = "a";
  const pair = (): [number, string] => [typeof y === "string" ? 1 : 2, "q"];
  console.log(show({ k: y = 5 }.k, ...pair(), { w: y }));
}

main();
