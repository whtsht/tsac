// error: Object is possibly 'null'.
let x: string | null = "a";
const g = (): void => {
  x = null;
};
if (x !== null) {
  g();
  console.log(x.length);
}
