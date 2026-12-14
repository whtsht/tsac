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

static _Noreturn void throw(const char *kind, const char *message);

static int format_number(double v, char *buf);

static inline void *gc_alloc(size_t size, bool has_pointers) {
  void *p = has_pointers ? GC_MALLOC(size) : GC_MALLOC_ATOMIC(size);
  if (p == NULL) {
    fputs("zelk: out of memory\n", stderr);
    abort();
  }
  return p;
}

static inline TsString *str_alloc(uint64_t len) {
  if (len > ZELK_STR_MAX_LEN) throw("RangeError", "Invalid string length");
  TsString *s = gc_alloc(sizeof(TsString) + (size_t)len * sizeof(uint16_t), false);
  s->len = (uint32_t)len;
  return s;
}

static inline double to_integer(double x) { return isnan(x) ? 0 : trunc(x); }

static inline uint32_t relative_pos(double pos, uint32_t len) {
  double p = to_integer(pos);
  if (p < 0) p += (double)len;
  if (p < 0) return 0;
  return p > (double)len ? len : (uint32_t)p;
}

static TsString str_empty;

static void out_bytes(const char *s, size_t n);
static void out_flush(void);

static _Noreturn void internal_error(const char *what);
static void install_stack_overflow_handler(void);

static uint32_t next_code_point(TsString *s, uint32_t *i);
static size_t put_utf8(uint32_t c, char *buf);
static char *utf8_encode(TsString *s, size_t *len);
static TsString *utf8_decode(const unsigned char *b, size_t n, bool strip_bom);

static void host_init(int argc, char **argv);

#endif
