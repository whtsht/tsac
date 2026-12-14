// error: Object is possibly 'undefined'
class A {
  next?: A;
  n: number = 1;
}
console.log(new A().next.n);
