export const KEY = Symbol();
export class B {
  [KEY](): number {
    return 2;
  }
}
