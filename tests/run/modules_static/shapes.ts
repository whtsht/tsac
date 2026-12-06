export class Square {
  declare side: number;
  constructor(side: number) {
    this.side = side;
  }
  static unit(): Square {
    return new Square(1);
  }
  static area(s: Square): number {
    return s.side * s.side;
  }
}
