// `x instanceof C` is true when the class of x is C or derives from C, and narrows x as TypeScript does.
class Animal {
  name: string;
  constructor(name: string) {
    this.name = name;
  }
  speak(): string {
    return this.name + " makes a sound";
  }
}
class Dog extends Animal {
  tricks: number;
  constructor(name: string, tricks: number) {
    super(name);
    this.tricks = tricks;
  }
  override speak(): string {
    return this.name + " barks";
  }
}
class Puppy extends Dog {}
class Cat extends Animal {
  lives: number = 9;
}
class Rock {
  weight: number = 5;
}

const animal = new Animal("generic");
const dog = new Dog("rex", 3);
const puppy = new Puppy("bit", 1);
const cat = new Cat("tom");
console.log("exact", animal instanceof Animal, dog instanceof Dog, cat instanceof Cat);
console.log("base", dog instanceof Animal, puppy instanceof Animal, puppy instanceof Dog);
console.log("derived", animal instanceof Dog, dog instanceof Puppy, dog instanceof Cat);

function classify(a: Animal): string {
  if (a instanceof Puppy) return "puppy " + a.tricks;
  if (a instanceof Dog) return "dog " + a.tricks;
  if (a instanceof Cat) return "cat " + a.lives;
  return "animal " + a.name;
}
console.log("classify", classify(animal), classify(dog), classify(puppy), classify(cat));

function pick(x: Dog | Cat | Rock): string {
  if (x instanceof Animal) {
    return x instanceof Dog ? "dog" : "cat " + x.lives;
  }
  return "rock " + x.weight;
}
console.log("union", pick(dog), pick(cat), pick(new Rock()));

function notDog(x: Dog | Cat): string {
  if (!(x instanceof Dog)) return "not dog " + x.lives;
  return "dog " + x.tricks;
}
console.log("negated", notDog(dog), notDog(cat));

function orUndefined(x: Dog | undefined): string {
  if (x instanceof Dog) return x.speak();
  return "none";
}
console.log("undefined", orUndefined(dog), orUndefined(undefined));

function fromUnknown(x: unknown): string {
  if (x instanceof Cat) return "cat " + x.lives;
  if (x instanceof Rock) return "rock " + x.weight;
  return "other";
}
console.log(
  "unknown",
  fromUnknown(cat),
  fromUnknown(new Rock()),
  fromUnknown(dog),
  fromUnknown(1),
  fromUnknown("s"),
);

function mixed(x: Dog | string | number | undefined): string {
  if (x instanceof Dog) return "dog " + x.name;
  return typeof x;
}
console.log("mixed", mixed(dog), mixed("s"), mixed(2), mixed(undefined));

const asValue = dog instanceof Animal && !(dog instanceof Cat);
console.log("value", asValue);
const objects: Animal[] = [animal, dog, cat, puppy];
let dogs = 0;
for (const o of objects) {
  if (o instanceof Dog) dogs += 1;
}
console.log("count", dogs);

const literal = { name: "lit" };
console.log("object literal", literal instanceof Animal);
