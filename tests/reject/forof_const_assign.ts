// error: because it is a constant.
// tsc: reject
for (const x of [1, 2]) x = 3;
