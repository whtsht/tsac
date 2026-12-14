class Account {
  readonly id: number;
  public owner: string;
  private balance: number = 0;
  protected history: number[] = [];

  constructor(id: number, owner: string) {
    this.id = id;
    this.owner = owner;
  }

  deposit(n: number): void {
    this.balance += n;
    this.record(n);
  }

  protected record(n: number): void {
    this.history.push(n);
  }

  private describe(): string {
    return this.owner + ":" + this.balance;
  }

  public summary(): string {
    return this.describe();
  }
}

class Savings extends Account {
  public readonly rate: number;
  constructor(id: number, owner: string, rate: number) {
    super(id, owner);
    this.rate = rate;
  }
  protected override record(n: number): void {
    this.history.push(n * 2);
  }
  count(): number {
    return this.history.length;
  }
  isSame(other: Savings): boolean {
    return other.history.length === this.history.length;
  }
}

const s = new Savings(1, "ann", 0.5);
s.deposit(10);
s.deposit(5);
s.owner = "bob";
console.log(s.id, s.rate, s.summary(), s.count(), s.isSame(s));
