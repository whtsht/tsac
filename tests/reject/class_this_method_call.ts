// error: 'this' cannot be used here because property 'y' is not definitely assigned
class P {
  declare x: number;
  declare y: number;
  constructor() {
    this.x = 1;
    this.show();
    this.y = 2;
  }
  show(): void {
    console.log(this.y);
  }
}
new P();
