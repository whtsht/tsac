// error: 'this' cannot be used here because property 'y' is not definitely assigned
// The method calls another method on this, which could read a property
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
