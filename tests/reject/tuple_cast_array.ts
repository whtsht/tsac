// error: conversion between different array types is not supported
const a: (string | number)[] = ["a", 1];
const t = a as [string, number];
console.log(t.length);
