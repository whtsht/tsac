const samples: string[] = [
  "",
  "abc-_.!~*'()",
  "a b;/?:@&=+$,#",
  '"<>[]{}|\\^`%',
  "café € \u{1F600}",
  "\u0000\u007f\u0080߿ࠀ￿",
];
for (const s of samples) {
  const c = encodeURIComponent(s);
  const u = encodeURI(s);
  console.log(c + " " + u);
  console.log(decodeURIComponent(c) === s, decodeURI(u) === s);
}
console.log(decodeURI("%3B%2F%3F%3A%40%26%3D%2B%24%2C%23%41%20"));
console.log(decodeURIComponent("%3B%2F%3F%3A%40%26%3D%2B%24%2C%23%41%20"));
console.log(decodeURI("%3b%2f") + " " + decodeURIComponent("%e2%82%ac%F0%9F%98%80"));
console.log(decodeURIComponent("100% pure".replace("% ", "%25 ")));
console.log(isNaN(0 / 0), isNaN(1), isNaN(-0), isNaN(1 / 0), isNaN(Math.max(1, 0 / 0)));
const counter = { n: 0 };
function next(): number {
  counter.n += 1;
  return counter.n;
}
console.log(isNaN(next()), counter.n);
