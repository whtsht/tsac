// error: conversion between different array types is not supported
// tsc: accept
// Arrays are invariant in tsac, so a run-time check cannot make the conversion safe
const a: (number | string)[] = [1];
const b = a as number[];
console.log(b.length);
