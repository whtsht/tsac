// error: for-of over strings is not supported
// tsc: accept
for (const c of "ab") console.log(c);
