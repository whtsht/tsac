// tsac runtime: conversions between numbers and strings (Number::toString and StringToNumber)
#include "internal.h"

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

// ---- StringToNumber ----

// StrWhiteSpaceChar: WhiteSpace (TAB, VT, FF, ZWNBSP and the Zs category) and LineTerminator
static bool is_str_whitespace(uint32_t c) {
  return c == 9 || c == 10 || c == 11 || c == 12 || c == 13 || c == 32 || c == 0xA0 || c == 0x1680 ||
         (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F ||
         c == 0x3000 || c == 0xFEFF;
}

static bool all_digits(const char *p, int base) {
  if (*p == '\0') return false;
  for (; *p != '\0'; p++) {
    int c = *p;
    bool ok = base == 16 ? ((c >= '0' && c <= '9') || ((c | 0x20) >= 'a' && (c | 0x20) <= 'f'))
                         : (c >= '0' && c < '0' + base);
    if (!ok) return false;
  }
  return true;
}

static const char *skip_decimal_digits(const char *p) {
  while (*p >= '0' && *p <= '9') p++;
  return p;
}

// Whether t matches StrUnsignedDecimalLiteral without Infinity: digits with an optional fraction (at
// least one digit in all) and an optional exponent
static bool is_unsigned_decimal(const char *t) {
  const char *p = skip_decimal_digits(t);
  bool digits = p != t;
  if (*p == '.') {
    const char *q = skip_decimal_digits(p + 1);
    digits = digits || q != p + 1;
    p = q;
  }
  if (!digits) return false;
  if (*p == 'e' || *p == 'E') {
    p++;
    if (*p == '+' || *p == '-') p++;
    const char *q = skip_decimal_digits(p);
    if (q == p) return false;
    p = q;
  }
  return *p == '\0';
}

// The value of the octal (bits = 3) or binary (bits = 1) digits, rounded to the nearest double:
// the digits are rewritten in hexadecimal, which strtod rounds correctly
static double non_decimal_value(const char *digits, int bits) {
  size_t n = strlen(digits);
  size_t total = n * (size_t)bits;
  size_t pad = (4 - total % 4) % 4;
  char *hex = tsac_gc_alloc(3 + (total + pad) / 4 + 1, false);
  hex[0] = '0';
  hex[1] = 'x';
  size_t h = 2;
  unsigned acc = 0;
  size_t count = pad;
  for (size_t i = 0; i < n; i++) {
    unsigned v = (unsigned)(digits[i] - '0');
    for (int k = bits - 1; k >= 0; k--) {
      acc = (acc << 1) | ((v >> k) & 1);
      count++;
      if (count == 4) {
        hex[h++] = "0123456789abcdef"[acc];
        acc = 0;
        count = 0;
      }
    }
  }
  hex[h] = '\0';
  return strtod(hex, NULL);
}

double tsac_sys_number_from_string(TsString *text) {
  uint32_t a = 0;
  uint32_t b = text->len;
  while (a < b && is_str_whitespace(text->data[a])) a++;
  while (b > a && is_str_whitespace(text->data[b - 1])) b--;
  if (a == b) return 0;
  char *t = tsac_gc_alloc((size_t)(b - a) + 1, false);
  for (uint32_t i = a; i < b; i++) {
    uint16_t c = text->data[i];
    if (c == 0 || c > 127) return NAN;
    t[i - a] = (char)c;
  }
  t[b - a] = '\0';
  // NonDecimalIntegerLiteral (no sign is allowed)
  if (t[0] == '0' && (t[1] | 0x20) == 'x') return all_digits(t + 2, 16) ? strtod(t, NULL) : NAN;
  if (t[0] == '0' && (t[1] | 0x20) == 'o') return all_digits(t + 2, 8) ? non_decimal_value(t + 2, 3) : NAN;
  if (t[0] == '0' && (t[1] | 0x20) == 'b') return all_digits(t + 2, 2) ? non_decimal_value(t + 2, 1) : NAN;
  // StrDecimalLiteral; strtod in the C locale rounds correctly
  const char *u = t[0] == '+' || t[0] == '-' ? t + 1 : t;
  if (strcmp(u, "Infinity") == 0) return t[0] == '-' ? -INFINITY : INFINITY;
  return is_unsigned_decimal(u) ? strtod(t, NULL) : NAN;
}

uint32_t tsac_to_uint32_slow(double v) {
  if (!isfinite(v)) return 0;
  // fmod computes the remainder of the integer trunc(v) modulo 2^32 exactly. A negative remainder is
  // moved into [0, 2^32).
  double m = fmod(trunc(v), 4294967296.0);
  if (m < 0) m += 4294967296.0;
  return (uint32_t)m;
}

// ---- Math ----

double tsac_math_round(double x) {
  // Math.round rounds halves toward +Infinity and keeps the sign of zero. Values in [-0.5, 0) give -0.
  if (!isfinite(x) || x == 0) return x;
  if (x > 0 && x < 0.5) return 0.0;
  if (x < 0 && x >= -0.5) return -0.0;
  // x - floor(x) is exact, so halves are recognized without rounding errors
  double r = floor(x);
  if (x - r >= 0.5) r += 1;
  return r;
}

double tsac_math_max(double a, double b) {
  if (isnan(a) || isnan(b)) return NAN;
  // +0 is larger than -0
  if (a == 0 && b == 0) return signbit(a) ? b : a;
  return a > b ? a : b;
}

double tsac_math_min(double a, double b) {
  if (isnan(a) || isnan(b)) return NAN;
  if (a == 0 && b == 0) return signbit(a) ? a : b;
  return a < b ? a : b;
}
