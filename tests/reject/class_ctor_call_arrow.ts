// error: 'this' cannot be used here because property 'y' is not definitely assigned
class P {
  declare y: number;
  constructor() {
    this.m();
    this.y = 1;
  }
  m(): void {
    const f = () => this;
    f();
  }
}
console.log(new P().y);
