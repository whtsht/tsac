// error: Property 'x' is used before being assigned.
class P {
  declare x: number;
  declare y: number;
  constructor() {
    this.y = this.x + 1;
    this.x = 1;
  }
}
console.log(new P().y);
