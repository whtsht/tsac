class Animal {
  declare name: string;
  declare legs: number;

  constructor(name: string, legs: number) {
    this.name = name;
    this.legs = legs;
  }

  sound(): string {
    return "...";
  }

  describe(times: number, end: string): string {
    return this.name + " says " + this.sound().repeat(times) + end;
  }

  walk(): number {
    return this.legs * 10;
  }
}

class Dog extends Animal {
  declare tricks: string[];

  constructor(name: string) {
    super(name, 4);
    this.tricks = [];
  }

  override sound(): string {
    return "woof";
  }

  learn(trick: string): void {
    this.tricks.push(trick);
  }
}

class Puppy extends Dog {
  override sound(): string {
    return "yip";
  }

  override describe(times: number): string {
    return "puppy " + this.name + " " + times + " " + this.tricks.length;
  }
}

class Bird extends Animal {
  declare canFly: boolean;

  constructor(name: string, canFly: boolean) {
    const legs = 2;
    super(name, legs);
    this.canFly = canFly;
  }

  override walk(): number {
    return this.canFly ? 0 : slowWalk(this);
  }
}

function slowWalk(a: Animal): number {
  return a.legs * 5;
}

const dog = new Dog("rex");
dog.learn("sit");
const puppy = new Puppy("bit");
puppy.learn("roll");
puppy.learn("stay");
const animals: Animal[] = [
  new Animal("thing", 0),
  dog,
  puppy,
  new Bird("tweety", true),
  new Bird("kiwi", false),
];
for (const a of animals) console.log("animal", a.describe(2, "!"), a.walk(), a.legs);

const a: Animal = puppy;
let d: Dog = dog;
d = puppy;
console.log("sounds", a.sound(), d.sound(), d.tricks.join(","), a === d, a === dog);
function loudest(x: Animal): string {
  return x.sound() + "!";
}
console.log("loudest", loudest(dog), loudest(puppy));

class Counter {
  bump(n: number): number {
    return n + this.step();
  }
  step(): number {
    return 1;
  }
}
class Double extends Counter {
  override step(): number {
    return 2;
  }
}
class Triple extends Double {
  declare extra: number;
  constructor() {
    super();
    this.extra = 1;
  }
  override step(): number {
    return 3 + this.extra;
  }
}
const counters: Counter[] = [new Counter(), new Double(), new Triple()];
let total = 0;
for (const c of counters) total = c.bump(total);
console.log(total);

class Base {
  declare log: string[];
  constructor() {
    this.log = [];
    this.init();
  }
  init(): void {
    this.log.push("base");
  }
}
class Derived extends Base {
  override init(): void {
    this.log.push("derived");
  }
}
console.log("init", new Base().log.join(), new Derived().log.join());

class Point {
  declare x: number;
  declare y: number;
  constructor(x: number, y: number) {
    console.log("Point", x, y);
    this.x = x;
    this.y = y;
  }
}
function arg(n: number): number {
  console.log("arg", n);
  return n;
}
class Point3 extends Point {
  declare z: number;
  constructor(x: number, y: number, z: number) {
    super(arg(x), arg(y));
    this.z = z;
  }
}
const p = new Point3(1, 2, 3);
console.log(p.x + p.y + p.z);

function count(xs: Animal[]): number {
  return xs.length;
}
const mixed = [dog, new Animal("cat", 4)];
console.log("mixed", count(mixed));
const either = mixed.length > 1 ? puppy : dog;
console.log("either", either.tricks.length, either.sound());
