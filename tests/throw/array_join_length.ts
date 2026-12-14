const big = "x".repeat(300000000);
const parts: string[] = [big, big];
console.log(parts.join("").length);
