// error: Object is possibly 'undefined'.
function f(): void {}
let s: string | undefined = "text";
try {
  s = undefined;
  f();
} catch {
  console.log(s.length);
}
