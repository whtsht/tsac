// error: generic method signatures are not supported yet
interface Box {
  get<T>(value: T): T;
}
const b: Box = { get: <T>(value: T): T => value };
console.log(b.get(1));
