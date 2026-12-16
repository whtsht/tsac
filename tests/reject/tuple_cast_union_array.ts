// error: conversion between different array types is not supported
const t: [number, string] = [1, "a"];
const a = t as (number | string)[];
a.fill("zz");
const n: number = t[0];
console.log(n * 2);
