const PATH_ERROR = Symbol();
const OTHER = Symbol("other");

function fail(which: number): number {
  if (which === 0) throw PATH_ERROR;
  if (which === 1) throw OTHER;
  if (which === 2) throw new Error("plain");
  return which;
}

for (let i = 0; i < 4; i++) {
  try {
    console.log(fail(i));
  } catch (e) {
    if (e === PATH_ERROR) console.log("path error");
    else if (e === OTHER) console.log("other");
    else if (typeof e === "symbol") console.log("some symbol");
    else console.log("not a symbol");
  }
}
