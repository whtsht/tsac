console.log("types_only");

const label = "label";

export interface T {
  n: number;
}

export function notImported(): string {
  return label;
}
