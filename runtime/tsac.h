// tsac runtime interface used by generated C code.
#ifndef TSAC_H
#define TSAC_H

#include <math.h>
#include <stdbool.h>
#include <stdint.h>

// console.log: tsac_log_begin, then one call per argument separated by tsac_log_sep, then tsac_log_end
void tsac_log_begin(void);
void tsac_log_sep(void);
void tsac_log_num(double v);
void tsac_log_bool(bool v);
void tsac_log_end(void);

// Formats a number like Number::toString (ECMAScript 6.1.6.1.20). Returns the length written.
// buf must have room for 32 bytes.
int tsac_format_number(double v, char *buf);

// Entry point produced by the compiler (top-level statements)
void tsac_main(void);

#endif
