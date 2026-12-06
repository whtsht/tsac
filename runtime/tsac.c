// The runtime as one translation unit: tsac passes only this file to the C compiler. Compiling the
// 11 files as separate translation units took about 300 ms longer per program (one compiler process
// per file), and calls between the files could not be inlined.
// Declares pipe2 (host.c), which creates pipes that are closed on exec. The definition must precede
// every system header.
#define _GNU_SOURCE
#include "array.c"
#include "error.c"
#include "host.c"
#include "main.c"
#include "map.c"
#include "number.c"
#include "object.c"
#include "output.c"
#include "string.c"
#include "utf8.c"
#include "value.c"
