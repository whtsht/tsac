// error: method 'toString' must take no parameters and return 'string' (converting an instance to a string calls it)
class A {
  toString(radix: number): string {
    return "a" + radix;
  }
}
console.log("" + new A());
