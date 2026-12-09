// error: Type 'Key' does not satisfy the constraint 'Hash'.
interface Hash {
  hash(): number;
}
class Key {
  hash(): string {
    return "k";
  }
}
function hashOf<K extends Hash>(k: K): number {
  return k.hash();
}
console.log(hashOf(new Key()));
