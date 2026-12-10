// Method calls whose receiver can have one class or several classes at run time; tsac calls the method
// directly in the first case (see src/opt/devirt.ts and tests/unit/devirt_test.ts)
class Shape {
  declare name: string;
  constructor(name: string) {
    this.name = name;
  }
  area(): number {
    return 0;
  }
  // Not overridden. The call of area depends on the class of this.
  describe(): string {
    return this.name + " " + this.area();
  }
}
class Square extends Shape {
  declare side: number;
  constructor(side: number) {
    super("square");
    this.side = side;
  }
  override area(): number {
    return this.side * this.side;
  }
}
class Circle extends Shape {
  constructor() {
    super("circle");
  }
  override area(): number {
    return 3;
  }
}
const square = new Square(2);
// The static type Square has no derived class
console.log(square.area());
const shapes: Shape[] = [square, new Circle(), new Shape("plain")];
for (const s of shapes) console.log(s.area(), s.describe());

// No instance of Animal is created, so a receiver of type Animal is a Dog
class Animal {
  sound(): string {
    return "...";
  }
  // Dog declares fewer parameters
  sum(a: number, b: number): number {
    return a + b;
  }
}
class Dog extends Animal {
  override sound(): string {
    return "woof";
  }
  override sum(a: number): number {
    return a * 10;
  }
}
const animal: Animal = new Dog();
console.log("animal", animal.sound(), animal.sum(1, 2));
