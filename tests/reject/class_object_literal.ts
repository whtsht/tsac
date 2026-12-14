// error: zelk compares class types by name
class P {
  declare x: number;
  constructor() {
    this.x = 1;
  }
}
const p: P = { x: 2 };
console.log(p.x);
