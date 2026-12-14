console.log("types.ts");

export interface Point {
  x: number;
  y: number;
}

export class Shape {
  name: string;
  constructor(name: string) {
    this.name = name;
  }
}
