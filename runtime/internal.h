// Declarations shared by the files of the tsac runtime; generated code does not include this header.
#ifndef TSAC_INTERNAL_H
#define TSAC_INTERNAL_H

#include "tsac.h"

#include <gc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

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

// Position given relative to the end when negative (the start and end of slice), clamped to [0, len]
static inline uint32_t tsac_relative_pos(double pos, uint32_t len) {
  double p = isnan(pos) ? 0 : trunc(pos);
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
