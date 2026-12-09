// error: optional properties are not supported yet
interface Shape {
  area?(): number;
}
const s: Shape = {};
console.log(s);
