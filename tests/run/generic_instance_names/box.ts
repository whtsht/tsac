export class Box<T> {
  name(): string {
    return "box";
  }
}
export function show<T>(v: T): string {
  return "show";
}
