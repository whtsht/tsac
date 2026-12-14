// error: Class 'A' incorrectly implements interface 'Named'. Types of property 'name' are incompatible.
interface Named {
  name(): string;
}
class A implements Named {
  name(): number {
    return 1;
  }
}
new A();
