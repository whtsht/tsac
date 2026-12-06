const scale = 3;

export function scaler(by: number): (x: number) => number {
  return (x) => x * by * scale;
}

export function each(xs: number[], f: (x: number) => void): void {
  xs.forEach((x) => f(x));
}

export const double = (x: number) => x * 2;
