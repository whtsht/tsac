// error: a method named 'valueOf' is not supported (JavaScript calls it when it converts an instance to a primitive value)
class A {
  valueOf(): number {
    return 1;
  }
}
console.log("" + new A());
