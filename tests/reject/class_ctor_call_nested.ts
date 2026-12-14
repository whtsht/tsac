// error: 'this' cannot be used here because property 'y' is not definitely assigned
class P {
  declare y: number;
  constructor() {
    this.outer();
    this.y = 1;
  }
  outer(): void {
    this.inner();
  }
  inner(): void {}
}
console.log(new P().y);
