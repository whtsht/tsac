interface Options {
  name: string | undefined;
  cookie: string[] | undefined;
  inner: Inner | undefined;
}

interface Inner {
  label: string | undefined;
}

function viaComparison(o: Options | undefined): number {
  if (o?.name !== undefined) return o.name.length;
  return -1;
}
console.log(viaComparison({ name: "abc", cookie: undefined, inner: undefined }));
console.log(viaComparison({ name: undefined, cookie: undefined, inner: undefined }));
console.log(viaComparison(undefined));

function viaTruthiness(o: Options | undefined): number {
  if (o?.cookie) return o.cookie.length;
  return -1;
}
console.log(viaTruthiness({ name: undefined, cookie: ["a", "b"], inner: undefined }));
console.log(viaTruthiness({ name: undefined, cookie: undefined, inner: undefined }));
console.log(viaTruthiness(undefined));

function viaElse(o: Options | undefined, other: boolean): string {
  if (other) return "other";
  else if (o?.name) return o.name + "!";
  return "none";
}
console.log(viaElse({ name: "x", cookie: undefined, inner: undefined }, false));
console.log(viaElse(undefined, false));

function deep(o: Options | undefined): number {
  if (o?.inner?.label !== undefined) return o.inner.label.length;
  return -1;
}
console.log(deep({ name: undefined, cookie: undefined, inner: { label: "lab" } }));
console.log(deep({ name: undefined, cookie: undefined, inner: undefined }));

function viaEquality(o: Options | undefined): number {
  if (o?.name === "k") return o.name.length;
  return -1;
}
console.log(viaEquality({ name: "k", cookie: undefined, inner: undefined }), viaEquality(undefined));

// An assignment drops the narrowing of the property.
function assigned(o: Options | undefined): number {
  if (o?.name !== undefined) {
    o.name = undefined;
    return o.name === undefined ? 0 : 1;
  }
  return -1;
}
console.log(assigned({ name: "n", cookie: undefined, inner: undefined }));
