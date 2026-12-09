// error: 'this' cannot be used here because property 'y' is not definitely assigned
// A compound assignment reads the property
class P {
  declare n: number;
  declare y: number;
  constructor() {
    this.n = 0;
    this.bump();
    this.y = 1;
  }
  bump(): void {
    this.n += 1;
  }
}
console.log(new P().n);
