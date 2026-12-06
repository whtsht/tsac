// error: Property 'y' has no initializer and is not definitely assigned in the constructor.
class P {
  declare x: number;
  declare y: number;
  constructor() {
    this.x = 1;
  }
}
console.log(new P().x);
