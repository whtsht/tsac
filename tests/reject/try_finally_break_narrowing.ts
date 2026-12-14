// error: Object is possibly 'undefined'.
let s: string | undefined = "a";
while (s !== undefined) {
  try {
    break;
  } finally {
    s = undefined;
  }
}
console.log(s.length);
