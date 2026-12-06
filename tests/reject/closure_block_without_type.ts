// error: an arrow function with a block body needs a return type annotation or an expected function type
const f = (x: number) => {
  return x + 1;
};
console.log(f(1));
