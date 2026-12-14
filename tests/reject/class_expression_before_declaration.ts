// error: Class 'C' used before its declaration.
console.log(new C().n);
const C = class {
  n: number = 1;
};
