class Temperature {
  #celsius: number = 0;
  reads: number = 0;

  get celsius(): number {
    this.reads += 1;
    return this.#celsius;
  }

  set celsius(v: number) {
    this.#celsius = v;
  }

  get fahrenheit(): number {
    return this.#celsius * 9 / 5 + 32;
  }

  set fahrenheit(v: number) {
    this.#celsius = (v - 32) * 5 / 9;
  }

  get name(): string {
    return "temperature";
  }

  get scale(): (n: number) => number {
    return (n: number): number => n * this.#celsius;
  }
}

class Kelvin extends Temperature {
  #offset: number = 273;
  override get name(): string {
    return "kelvin " + this.#offset;
  }
}

const t = new Temperature();
t.celsius = 100;
console.log(t.celsius, t.fahrenheit, t.name);
t.fahrenheit = 32;
console.log(t.celsius, t.reads, t.scale(3));
const k: Temperature = new Kelvin();
k.celsius = 5;
console.log("derived", k.name, k.celsius, k.fahrenheit);
