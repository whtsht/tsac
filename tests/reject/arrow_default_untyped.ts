// error: parameter 'n' needs a type annotation or an expected function type
const inc = (n = 1): number => n + 1;
console.log(inc());
