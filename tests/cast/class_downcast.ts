// `as` from a base class to a derived class checks that the instance belongs to the derived class or to
// a class derived from it
class A {
  name(): string {
    return "A";
  }
}
class B extends A {
  override name(): string {
    return "B";
  }
}
class C extends B {
  override name(): string {
    return "C";
  }
}
const items: A[] = [new A(), new B(), new C()];
const first = items[2];
if (first !== undefined) console.log("first", (first as B).name(), (first as C).name());
const u: unknown = new C();
console.log("unknown", (u as A).name(), (u as B).name());
const second: A = new B();
const c = second as C;
