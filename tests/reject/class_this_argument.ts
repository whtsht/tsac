// error: 'this' cannot be used here because property 'x' is not definitely assigned
class P {
  declare x: number;
  constructor() {
    show(this);
    this.x = 1;
  }
}
function show(p: P): void {
  console.log(p.x);
}
new P();
