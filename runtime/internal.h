#ifndef TSAC_INTERNAL_H
#define TSAC_INTERNAL_H

#include "tsac.h"

#define GC_INITIAL_HEAP_SIZE ((size_t)64 << 20)
#include <gc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TSAC_STR_MAX_LEN 536870888u

#define TSAC_ARR_MAX_LEN 134217728u

#define TSAC_HOLE ((TsValue){TSAC_TAG_HOLE, {.num = 0}})

struct TsMap {
  TsMapTable *table;
  bool string_keys;
};

#define TSAC_MAP_MAX_CAPACITY 16777216u

_Noreturn void tsac_throw(const char *kind, const char *message);
_Noreturn void tsac_fatal(const char *kind, const char *message);

int tsac_format_number(double v, char *buf);

static inline void *tsac_gc_alloc(size_t size, bool has_pointers) {
  void *p = has_pointers ? GC_MALLOC(size) : GC_MALLOC_ATOMIC(size);
  if (p == NULL) {
    fputs("tsac: out of memory\n", stderr);
    abort();
  }
  return p;
}

static inline TsString *tsac_str_alloc(uint64_t len) {
  if (len > TSAC_STR_MAX_LEN) tsac_throw("RangeError", "Invalid string length");
  TsString *s = tsac_gc_alloc(sizeof(TsString) + (size_t)len * sizeof(uint16_t), false);
  s->len = (uint32_t)len;
  return s;
}

static inline double tsac_to_integer(double x) { return isnan(x) ? 0 : trunc(x); }

static inline uint32_t tsac_relative_pos(double pos, uint32_t len) {
  double p = tsac_to_integer(pos);
  if (p < 0) p += (double)len;
  if (p < 0) return 0;
  return p > (double)len ? len : (uint32_t)p;
}

extern TsString tsac_str_empty;

void tsac_out_bytes(const char *s, size_t n);
void tsac_out_flush(void);

_Noreturn void tsac_internal_error(const char *what);
void tsac_install_stack_overflow_handler(void);

uint32_t tsac_next_code_point(TsString *s, uint32_t *i);
size_t tsac_put_utf8(uint32_t c, char *buf);
char *tsac_utf8_encode(TsString *s, size_t *len);
TsString *tsac_utf8_decode(const unsigned char *b, size_t n, bool strip_bom);

void tsac_host_init(int argc, char **argv);

#endif
