// tsac runtime.
#include "tsac.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

// ---- Output buffer for stdout ----

static char *out_buf;
static size_t out_len;
static size_t out_cap;

static void out_flush(void) {
  size_t off = 0;
  while (off < out_len) {
    ssize_t n = write(1, out_buf + off, out_len - off);
    if (n <= 0) break;
    off += (size_t)n;
  }
  out_len = 0;
}

static void out_bytes(const char *s, size_t n) {
  if (out_len + n > out_cap) {
    size_t cap = out_cap == 0 ? 65536 : out_cap;
    while (out_len + n > cap) cap *= 2;
    out_buf = realloc(out_buf, cap);
    if (out_buf == NULL) abort();
    out_cap = cap;
  }
  memcpy(out_buf + out_len, s, n);
  out_len += n;
  if (out_len >= 65536) out_flush();
}

// ---- Number formatting ----

// Number::toString for finite, positive, non-zero v. Finds the shortest decimal digit string
// that converts back to v, then lays it out according to the specification.
static int format_positive(double v, char *buf) {
  char tmp[40];
  char digits[24];
  int k = 0;
  int exp10 = 0;
  for (int prec = 1; prec <= 17; prec++) {
    snprintf(tmp, sizeof tmp, "%.*e", prec - 1, v);
    if (strtod(tmp, NULL) == v || prec == 17) {
      // tmp has the form d[.ddd]e[+-]xx
      char *e = strchr(tmp, 'e');
      k = 0;
      for (char *p = tmp; p < e; p++) {
        if (*p != '.') digits[k++] = *p;
      }
      exp10 = atoi(e + 1);
      break;
    }
  }
  while (k > 1 && digits[k - 1] == '0') k--;
  digits[k] = '\0';
  int n = exp10 + 1; // position of the decimal point relative to the digits
  int len = 0;
  if (k <= n && n <= 21) {
    memcpy(buf, digits, (size_t)k);
    len = k;
    for (int i = 0; i < n - k; i++) buf[len++] = '0';
  } else if (0 < n && n <= 21) {
    memcpy(buf, digits, (size_t)n);
    len = n;
    buf[len++] = '.';
    memcpy(buf + len, digits + n, (size_t)(k - n));
    len += k - n;
  } else if (-6 < n && n <= 0) {
    buf[len++] = '0';
    buf[len++] = '.';
    for (int i = 0; i < -n; i++) buf[len++] = '0';
    memcpy(buf + len, digits, (size_t)k);
    len += k;
  } else {
    int e = n - 1;
    buf[len++] = digits[0];
    if (k > 1) {
      buf[len++] = '.';
      memcpy(buf + len, digits + 1, (size_t)(k - 1));
      len += k - 1;
    }
    len += snprintf(buf + len, 16, "e%c%d", e < 0 ? '-' : '+', e < 0 ? -e : e);
  }
  buf[len] = '\0';
  return len;
}

int tsac_format_number(double v, char *buf) {
  if (isnan(v)) return (int)(strcpy(buf, "NaN"), 3);
  if (v == 0) return (int)(strcpy(buf, "0"), 1);
  if (isinf(v)) {
    if (v > 0) return (int)(strcpy(buf, "Infinity"), 8);
    return (int)(strcpy(buf, "-Infinity"), 9);
  }
  if (v < 0) {
    buf[0] = '-';
    return 1 + format_positive(-v, buf + 1);
  }
  return format_positive(v, buf);
}

// ---- console.log ----

void tsac_log_begin(void) {}

void tsac_log_sep(void) { out_bytes(" ", 1); }

void tsac_log_num(double v) {
  // console.log prints negative zero as "-0", unlike Number::toString
  if (v == 0 && signbit(v)) {
    out_bytes("-0", 2);
    return;
  }
  char buf[32];
  int n = tsac_format_number(v, buf);
  out_bytes(buf, (size_t)n);
}

void tsac_log_bool(bool v) {
  if (v) out_bytes("true", 4);
  else out_bytes("false", 5);
}

void tsac_log_end(void) { out_bytes("\n", 1); }

// ---- Entry point ----

int main(void) {
  tsac_main();
  out_flush();
  return 0;
}
