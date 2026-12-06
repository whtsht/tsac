console.log("shapes evaluated");

export interface Square {
  side: number;
}

export const UNIT = 1;

export function square(n: number): number {
  return n * n;
}

export function area(s: Square): number {
  return square(s.side);
}

export function name(): string {
  return "shapes";
}
