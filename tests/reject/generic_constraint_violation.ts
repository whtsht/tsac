// error: Type 'X' does not satisfy the constraint 'Hash'.
interface Hash {
  hash(): number;
}
class Table<K extends Hash> {
  declare key: K;
  constructor(key: K) {
    this.key = key;
  }
}
class Holder<X> {
  declare table: Table<X>;
  constructor(table: Table<X>) {
    this.table = table;
  }
}
console.log("declared");
