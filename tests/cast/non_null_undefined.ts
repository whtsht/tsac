// JavaScript does not check a non-null assertion; zelk checks it as it checks 'as'.
const counts = new Map<string, string>();
counts.set("a", "x");
console.log(counts.get("a")!);
const missing: string = counts.get("b")!;
