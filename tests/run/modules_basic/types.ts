export interface Point {
  x: number;
  y: number;
}

export type Shape = { k: "circle"; r: number } | { k: "rect"; w: number; h: number };

export const ORIGIN: Point = { x: 0, y: 0 };
