// error: Static property 'prototype' conflicts with built-in property 'Function.prototype'
class A {
  static prototype(): number {
    return 1;
  }
}
console.log(typeof A);
