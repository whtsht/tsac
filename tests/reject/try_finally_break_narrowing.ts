// error: Object is possibly 'undefined'.
let s: string | undefined = "text";
while (true) {
  try {
    break;
  } finally {
    s = undefined;
  }
}
console.log(s.length);
