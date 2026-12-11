// Method calls that the classes flowing into variables, properties and parameters resolve (see
// src/opt/devirt.ts and tests/unit/devirt_test.ts)
class Shape {
  area(): number {
    return 0;
  }
}
class Square extends Shape {
  override area(): number {
    return 4;
  }
}
class Circle extends Shape {
  override area(): number {
    return 3;
  }
}
class Holder {
  declare one: Shape;
  declare two: Shape;
  constructor(flag: boolean) {
    this.one = new Square();
    this.two = flag ? new Square() : new Circle();
  }
}
function measure(s: Shape): number {
  return s.area();
}
function measureSquare(s: Shape): number {
  return s.area();
}
const h = new Holder(false);
const shapes: Shape[] = [new Square(), new Circle()];
const first = shapes[0] as Shape;
const viaArrow = (s: Shape): number => s.area();
console.log(
  h.one.area(),
  h.two.area(),
  measure(h.one) + measure(h.two),
  measureSquare(new Square()),
  first.area(),
  viaArrow(new Circle()),
);
