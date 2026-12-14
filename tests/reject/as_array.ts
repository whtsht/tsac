// error: conversion between different array types is not supported
const a: (number | string)[] = [1];
const b = a as number[];
console.log(b.length);
