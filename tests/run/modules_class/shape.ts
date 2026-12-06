export class Shape {
  declare w: number;
  declare h: number;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
  }

  area(): number {
    return this.w * this.h;
  }
}

export function unit(): Shape {
  return new Shape(1, 1);
}
