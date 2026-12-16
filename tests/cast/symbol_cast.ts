function asSymbol(x: unknown): symbol {
  return x as symbol;
}
console.log(asSymbol(Symbol.for("a")).description);
asSymbol("a");
