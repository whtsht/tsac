#ifndef ZELK_INTERNAL_H
#define ZELK_INTERNAL_H

#include "zelk.h"

#define GC_INITIAL_HEAP_SIZE ((size_t)64 << 20)
#include <gc.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define ZELK_STR_MAX_LEN 536870888u

#define ZELK_ARR_MAX_LEN 134217728u

#define ZELK_HOLE ((TsValue){ZELK_TAG_HOLE, {.num = 0}})

struct TsMap {
  TsMapTable *table;
  bool string_keys;
};

#define ZELK_MAP_MAX_CAPACITY 16777216u

_Noreturn void zelk_throw(const char *kind, const char *message);

int zelk_format_number(double v, char *buf);

static inline void *zelk_gc_alloc(size_t size, bool has_pointers) {
  void *p = has_pointers ? GC_MALLOC(size) : GC_MALLOC_ATOMIC(size);
  if (p == NULL) {
    fputs("zelk: out of memory\n", stderr);
    abort();
  }
  return p;
}

static inline TsString *zelk_str_alloc(uint64_t len) {
  if (len > ZELK_STR_MAX_LEN) zelk_throw("RangeError", "Invalid string length");
  TsString *s = zelk_gc_alloc(sizeof(TsString) + (size_t)len * sizeof(uint16_t), false);
  s->len = (uint32_t)len;
  return s;
}

static inline double zelk_to_integer(double x) { return isnan(x) ? 0 : trunc(x); }

static inline uint32_t zelk_relative_pos(double pos, uint32_t len) {
  double p = zelk_to_integer(pos);
  if (p < 0) p += (double)len;
  if (p < 0) return 0;
  return p > (double)len ? len : (uint32_t)p;
}

extern TsString zelk_str_empty;

void zelk_out_bytes(const char *s, size_t n);
void zelk_out_flush(void);

_Noreturn void zelk_internal_error(const char *what);
void zelk_install_stack_overflow_handler(void);

uint32_t zelk_next_code_point(TsString *s, uint32_t *i);
size_t zelk_put_utf8(uint32_t c, char *buf);
char *zelk_utf8_encode(TsString *s, size_t *len);
TsString *zelk_utf8_decode(const unsigned char *b, size_t n, bool strip_bom);

void zelk_host_init(int argc, char **argv);

#endif
