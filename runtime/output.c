// tsac runtime: the output buffer for stdout and console.log
#include "internal.h"

#include <unistd.h>

// ---- Output buffer for stdout ----

static char *out_buf;
static size_t out_len;
static size_t out_cap;

void tsac_out_flush(void) {
  size_t off = 0;
  while (off < out_len) {
    ssize_t n = write(1, out_buf + off, out_len - off);
    if (n <= 0) break;
    off += (size_t)n;
  }
  out_len = 0;
}

void tsac_out_bytes(const char *s, size_t n) {
  if (out_len + n > out_cap) {
    size_t cap = out_cap == 0 ? 65536 : out_cap;
    while (out_len + n > cap) cap *= 2;
    out_buf = realloc(out_buf, cap);
    if (out_buf == NULL) abort();
    out_cap = cap;
  }
  memcpy(out_buf + out_len, s, n);
  out_len += n;
  if (out_len >= 65536) tsac_out_flush();
}

// ---- console.log ----

void tsac_log_begin(void) {}

void tsac_log_sep(void) { tsac_out_bytes(" ", 1); }

void tsac_log_num(double v) {
  // console.log prints negative zero as "-0", unlike Number::toString
  if (v == 0 && signbit(v)) {
    tsac_out_bytes("-0", 2);
    return;
  }
  char buf[32];
  int n = tsac_format_number(v, buf);
  tsac_out_bytes(buf, (size_t)n);
}

void tsac_log_bool(bool v) {
  if (v) tsac_out_bytes("true", 4);
  else tsac_out_bytes("false", 5);
}

void tsac_log_str(TsString *s) {
  char buf[256];
  size_t n = 0;
  uint32_t i = 0;
  while (i < s->len) {
    if (n + 4 > sizeof buf) {
      tsac_out_bytes(buf, n);
      n = 0;
    }
    n += tsac_put_utf8(tsac_next_code_point(s, &i), buf + n);
  }
  tsac_out_bytes(buf, n);
}

void tsac_log_val(TsValue v) {
  switch (v.tag) {
  case TSAC_TAG_UNDEFINED:
    tsac_out_bytes("undefined", 9);
    return;
  case TSAC_TAG_NULL:
    tsac_out_bytes("null", 4);
    return;
  case TSAC_TAG_NUMBER:
    tsac_log_num(v.u.num);
    return;
  case TSAC_TAG_BOOLEAN:
    tsac_log_bool(v.u.boolean);
    return;
  case TSAC_TAG_STRING:
    tsac_log_str(v.u.str);
    return;
  default:
    tsac_internal_error("console.log of an array, an object or a map");
  }
}

void tsac_log_end(void) { tsac_out_bytes("\n", 1); }
