// error: property 'size' has a 'set' accessor but no 'get' accessor
class A {
  n: number = 0;
  set size(v: number) {
    this.n = v;
  }
}
console.log(new A().size === undefined);
