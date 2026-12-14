class Store {
  read(key: string): string;
  read(key: string, fallback: number): number;
  read(key: string, fallback?: number): string | number {
    return key === "n" ? 1 : "text";
  }
}
const s = new Store();
const a: string = s.read("a");
console.log("a", a);
const n: string = s.read("n");
