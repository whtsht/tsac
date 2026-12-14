// error: Object is possibly 'undefined'.
let s: string | undefined = "a";
try {
  s = undefined;
  console.log(1);
} catch {
  console.log(s.length);
}
