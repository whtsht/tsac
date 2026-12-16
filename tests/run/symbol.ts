const none = Symbol();
const named = Symbol("named");
const empty = Symbol("");
console.log(String(none));
console.log(String(named));
console.log(String(empty));
console.log(typeof none);
console.log(none === none, none === named, none !== named, named === Symbol("named"));
console.log(named.description);
console.log(empty.description);
console.log(none.description);
console.log(String(named));
console.log(none.toString());
console.log(named.toString().length);

const registered = Symbol.for("registered");
console.log(registered === Symbol.for("registered"), registered === Symbol("registered"));
console.log(registered.description);
console.log(Symbol.for("other") === registered);

const unique: unique symbol = Symbol("unique");
const widened: symbol = unique;
console.log(widened === unique);

function describe(x: symbol | string | number): string {
  if (typeof x === "symbol") return "symbol " + x.toString();
  if (typeof x === "string") return "string " + x;
  return "number";
}
console.log(describe(named));
console.log(describe("s"));
console.log(describe(1));

function isSymbol(x: unknown): boolean {
  return typeof x === "symbol";
}
console.log(isSymbol(named), isSymbol("named"), isSymbol(undefined));

function same(x: unknown, y: symbol): boolean {
  return x === y;
}
console.log(same(named, named), same(none, named), same("named", named));

function optional(x?: symbol): string {
  return x === undefined ? "none" : String(x);
}
console.log(optional());
console.log(optional(named));

class Holder {
  tag: symbol;
  constructor(tag: symbol) {
    this.tag = tag;
  }
}
const h = new Holder(registered);
console.log(h.tag === Symbol.for("registered"));
console.log(h.tag.description);

const tags = [none, named];
console.log(tags.length, tags[1] === named);

function build(description: string): symbol {
  return Symbol(description);
}
console.log(build("x") === build("x"));
const kept = build("x");
console.log(kept === kept);
