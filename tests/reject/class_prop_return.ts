// error: property 'x' is not definitely assigned when the constructor returns here
class P {
  declare x: number;
  constructor(b: boolean) {
    if (b) {
      return;
    }
    this.x = 1;
  }
}
console.log(new P(false).x);
