// tsac runtime interface used by generated C code.
#ifndef TSAC_H
#define TSAC_H

#include <math.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// Immutable string of UTF-16 code units. Literals are static objects; other strings are allocated
// with the garbage collector.
typedef struct TsString {
  uint32_t len;
  uint16_t data[];
} TsString;

// Maximum string length, equal to V8's String::kMaxLength on 64-bit targets. Creating a longer
// string throws a RangeError, as in V8.
#define TSAC_STR_MAX_LEN 536870888u

TsString *tsac_str_concat(TsString *a, TsString *b);
// ToString of a number (Number::toString; -0 gives "0") and of a boolean
TsString *tsac_str_from_num(double v);
TsString *tsac_str_from_bool(bool v);
bool tsac_str_eq(TsString *a, TsString *b);
// Compares by UTF-16 code units (IsLessThan for strings). Returns -1, 0 or 1.
int tsac_str_compare(TsString *a, TsString *b);
// String.prototype.charCodeAt: NaN when the truncated position is out of range
double tsac_str_char_code_at(TsString *s, double pos);

// Mutable array. Elements are stored unboxed in the representation of the element type (double,
// bool, or a pointer for strings and arrays); the generated code knows the element type statically.
// len <= cap; data has room for cap elements.
typedef struct TsArray {
  uint32_t len;
  uint32_t cap;
  uint32_t elem_size;
  // Whether elements are pointers that the garbage collector must scan
  bool has_pointers;
  void *data;
} TsArray;

#define TSAC_ARR_DATA(a, T) ((T *)(a)->data)

// Maximum length that push can reach: in V8 (measured with Deno 2.9.8), push throws
// "RangeError: Invalid array length" when the array already has 2^27 elements.
#define TSAC_ARR_MAX_LEN 134217728u

// Creates an array of len elements; the caller stores the elements.
TsArray *tsac_arr_new(uint32_t len, size_t elem_size, bool has_pointers);
// Array.prototype.push with one argument. Returns the new length.
double tsac_arr_push_f64(TsArray *a, double v);
double tsac_arr_push_bool(TsArray *a, bool v);
double tsac_arr_push_ptr(TsArray *a, void *v);

// Reports an uncaught exception the way Deno does and exits with code 1.
_Noreturn void tsac_throw(const char *kind, const char *message);

// console.log: tsac_log_begin, then one call per argument separated by tsac_log_sep, then tsac_log_end
void tsac_log_begin(void);
void tsac_log_sep(void);
void tsac_log_num(double v);
void tsac_log_bool(bool v);
void tsac_log_str(TsString *s);
void tsac_log_end(void);

// Formats a number like Number::toString (ECMAScript 6.1.6.1.20). Returns the length written.
// buf must have room for 32 bytes.
int tsac_format_number(double v, char *buf);

// Entry point produced by the compiler (top-level statements)
void tsac_main(void);

#endif
