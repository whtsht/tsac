#include "internal.h"

#include <unistd.h>

static char *out_buf;
static size_t out_len;
static size_t out_cap;

void zelk_out_flush(void) {
  size_t off = 0;
  while (off < out_len) {
    ssize_t n = write(1, out_buf + off, out_len - off);
    if (n <= 0) break;
    off += (size_t)n;
  }
  out_len = 0;
}

void zelk_out_bytes(const char *s, size_t n) {
  if (out_len + n > out_cap) {
    size_t cap = out_cap == 0 ? 65536 : out_cap;
    while (out_len + n > cap) cap *= 2;
    out_buf = realloc(out_buf, cap);
    if (out_buf == NULL) abort();
    out_cap = cap;
  }
  memcpy(out_buf + out_len, s, n);
  out_len += n;
  if (out_len >= 65536) zelk_out_flush();
}

void zelk_log_sep(void) { zelk_out_bytes(" ", 1); }

void zelk_log_num(double v) {
  if (v == 0 && signbit(v)) {
    zelk_out_bytes("-0", 2);
    return;
  }
  char buf[32];
  int n = zelk_format_number(v, buf);
  zelk_out_bytes(buf, (size_t)n);
}

void zelk_log_bool(bool v) {
  if (v) zelk_out_bytes("true", 4);
  else zelk_out_bytes("false", 5);
}

void zelk_log_str(TsString *s) {
  char buf[256];
  size_t n = 0;
  uint32_t i = 0;
  while (i < s->len) {
    if (n + 4 > sizeof buf) {
      zelk_out_bytes(buf, n);
      n = 0;
    }
    n += zelk_put_utf8(zelk_next_code_point(s, &i), buf + n);
  }
  zelk_out_bytes(buf, n);
}

void zelk_log_val(TsValue v) {
  switch (v.tag) {
  case ZELK_TAG_UNDEFINED:
    zelk_out_bytes("undefined", 9);
    return;
  case ZELK_TAG_NULL:
    zelk_out_bytes("null", 4);
    return;
  case ZELK_TAG_NUMBER:
    zelk_log_num(v.u.num);
    return;
  case ZELK_TAG_BOOLEAN:
    zelk_log_bool(v.u.boolean);
    return;
  case ZELK_TAG_STRING:
    zelk_log_str(v.u.str);
    return;
  default:
    zelk_internal_error("console.log of an array, an object or a map");
  }
}

void zelk_log_end(void) { zelk_out_bytes("\n", 1); }
