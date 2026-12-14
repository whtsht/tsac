// error: Cannot assign to 'id' because it is a read-only property.
class A {
  readonly id: number;
  constructor(id: number) {
    this.id = id;
  }
}
const a = new A(1);
a.id = 2;
console.log(a.id);
