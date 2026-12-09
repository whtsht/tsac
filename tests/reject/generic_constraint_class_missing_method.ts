// error: Type 'Key' does not satisfy the constraint 'Hash'.
interface Hash {
  hash(): number;
}
class Key {
  name(): string {
    return "k";
  }
}
class Table<K extends Hash> {
  size(): number {
    return 0;
  }
}
const t = new Table<Key>();
console.log(t.size());
