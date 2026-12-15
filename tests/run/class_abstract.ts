export abstract class Shape {
  abstract area(): number;
  abstract scale(factor: number): void;
  describe(): string {
    return this.area() + " " + this.size();
  }
  protected abstract size(): string;
}

abstract class Round extends Shape {
  abstract override area(): number;
  protected size(): string {
    return "round";
  }
}

class Circle extends Round {
  r: number;
  constructor(r: number) {
    super();
    this.r = r;
  }
  area(): number {
    return this.r * this.r * 3;
  }
  scale(factor: number): void {
    this.r = this.r * factor;
  }
}

class Square extends Shape {
  side = 2;
  area(): number {
    return this.side * this.side;
  }
  scale(factor: number): void {
    this.side = this.side * factor;
  }
  protected size(): string {
    return "square";
  }
}

const shapes: Shape[] = [new Circle(2), new Square()];
for (const s of shapes) {
  s.scale(2);
  console.log(s.describe());
}

abstract class Event {
  abstract readonly name: string;
  abstract wait(): void;
}

function label(e: Event | undefined): string {
  return e === undefined ? "none" : "event";
}
console.log(label(undefined));
