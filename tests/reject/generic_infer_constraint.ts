// error: Type 'T' does not satisfy the constraint 'Hash'.
interface Hash {
  hash(): number;
}
function hashOf<K extends Hash>(key: K): number {
  return key.hash();
}
class Box<T> {
  declare value: T;
  constructor(value: T) {
    this.value = value;
  }
  hash(): number {
    return hashOf(this.value);
  }
}
console.log("declared");
