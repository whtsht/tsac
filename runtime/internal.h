// Declarations shared by the files of the tsac runtime; generated code does not include this header.
#ifndef TSAC_INTERNAL_H
#define TSAC_INTERNAL_H

#include "tsac.h"

// GC_INIT expands the heap to this size. With the collector's default of 64 KiB, it collects many times
// while the heap grows. The environment variable GC_INITIAL_HEAP_SIZE can still select a larger heap.
#define GC_INITIAL_HEAP_SIZE ((size_t)64 << 20)
#include <gc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Maximum string length, equal to V8's String::kMaxLength on 64-bit targets. Creating a longer
// string throws a RangeError, as in V8.
#define TSAC_STR_MAX_LEN 536870888u

// Maximum length of an array: in V8 (measured with Deno 2.9.8), push throws
// "RangeError: Invalid array length" when the array already has 2^27 elements, and concat throws it
// when the result would have more than 2^27 elements.
#define TSAC_ARR_MAX_LEN 134217728u

#define TSAC_HOLE ((TsValue){TSAC_TAG_HOLE, {.num = 0}})

// The layout of a map follows V8's OrderedHashMap: entries are appended in insertion order to the
// entry array of a table, a deleted entry stays in the array marked as deleted, and buckets chain the
// entries by hash. When the entry array is full, the map moves its entries to a new
// table: of the same capacity when at least half of the entries are deleted, otherwise of twice the
// capacity. A deletion that leaves fewer live entries than a quarter of the capacity moves them to a
// table of half the capacity. The replaced table records its successor, so an iterator that was
// walking it continues in the new table (see tsac_map_next). The capacities and the conditions are
// those of V8, so a set throws "RangeError: Map maximum size exceeded" exactly where V8 throws it.
struct TsMap {
  TsMapTable *table;
  bool string_keys;
};

// V8's OrderedHashMap::MaxCapacity on 64-bit targets: a map holds at most 2^24 entries, deleted
// entries included (measured with Deno 2.9.8)
#define TSAC_MAP_MAX_CAPACITY 16777216u

// Reports an uncaught exception the way Deno does and exits with code 1.
_Noreturn void tsac_throw(const char *kind, const char *message);

// Formats a number like Number::toString (ECMAScript 6.1.6.1.20). Returns the length written.
// buf must have room for 32 bytes.
int tsac_format_number(double v, char *buf);

// Allocates with the garbage collector; has_pointers tells whether the collector must scan the block.
// Aborts when memory is exhausted.
static inline void *tsac_gc_alloc(size_t size, bool has_pointers) {
  void *p = has_pointers ? GC_MALLOC(size) : GC_MALLOC_ATOMIC(size);
  if (p == NULL) {
    fputs("tsac: out of memory\n", stderr);
    abort();
  }
  return p;
}

// A string of len code units for the caller to fill; throws a RangeError when len exceeds the maximum
// string length
static inline TsString *tsac_str_alloc(uint64_t len) {
  if (len > TSAC_STR_MAX_LEN) tsac_throw("RangeError", "Invalid string length");
  // The data contains no pointers, so the collector does not scan it
  TsString *s = tsac_gc_alloc(sizeof(TsString) + (size_t)len * sizeof(uint16_t), false);
  s->len = (uint32_t)len;
  return s;
}

// ToIntegerOrInfinity (ECMAScript 7.1.5): NaN becomes 0, and other values are truncated toward zero
static inline double tsac_to_integer(double x) { return isnan(x) ? 0 : trunc(x); }

// Position given relative to the end when negative (the start and end of slice), clamped to [0, len]
static inline uint32_t tsac_relative_pos(double pos, uint32_t len) {
  double p = tsac_to_integer(pos);
  if (p < 0) p += (double)len;
  if (p < 0) return 0;
  return p > (double)len ? len : (uint32_t)p;
}

extern TsString tsac_str_empty;

// Appends bytes to the buffer of stdout, and writes the buffer to file descriptor 1. tsac_out_flush
// uses only write(2), so the stack overflow handler may call it.
void tsac_out_bytes(const char *s, size_t n);
void tsac_out_flush(void);

// Reports a bug of tsac (an operation that the checker should have excluded) and aborts
_Noreturn void tsac_internal_error(const char *what);
void tsac_install_stack_overflow_handler(void);

// The code point of s at *i, advancing *i past it; a lone surrogate gives U+FFFD, as Deno's
// conversion to UTF-8 does
uint32_t tsac_next_code_point(TsString *s, uint32_t *i);
// Writes the UTF-8 encoding of c to buf, which has room for 4 bytes. Returns the number of bytes.
size_t tsac_put_utf8(uint32_t c, char *buf);
// The UTF-8 encoding of s, followed by a NUL byte; *len receives the length without it
char *tsac_utf8_encode(TsString *s, size_t *len);
// Decodes bytes with the WHATWG UTF-8 decoder (Encoding Standard, "UTF-8 decoder"): each maximal
// subsequence that does not start a valid sequence becomes U+FFFD. With strip_bom, a leading byte order
// mark is removed, as TextDecoder does by default. Returns NULL when the result exceeds the maximum
// string length.
TsString *tsac_utf8_decode(const unsigned char *b, size_t n, bool strip_bom);

// Records the command line arguments for tsac_sys_args
void tsac_host_init(int argc, char **argv);

#endif
