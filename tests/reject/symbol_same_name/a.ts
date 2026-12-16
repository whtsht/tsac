export const KEY = Symbol();
export class A {
  [KEY](): number {
    return 1;
  }
}
