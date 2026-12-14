// error: Cannot assign to 'id' because it is a read-only property.
class A {
  readonly id: number = 1;
  reset(): void {
    this.id = 0;
  }
}
new A().reset();
