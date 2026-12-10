// tsac runtime: strings
#include "internal.h"

TsString *tsac_str_concat(TsString *a, TsString *b) {
  // Strings are immutable and have no identity, so an operand can be returned as is
  if (a->len == 0) return b;
  if (b->len == 0) return a;
  TsString *s = tsac_str_alloc((uint64_t)a->len + b->len);
  memcpy(s->data, a->data, a->len * sizeof(uint16_t));
  memcpy(s->data + a->len, b->data, b->len * sizeof(uint16_t));
  return s;
}

TsString *tsac_str_from_num(double v) {
  char buf[32];
  int n = tsac_format_number(v, buf);
  TsString *s = tsac_str_alloc((uint64_t)n);
  for (int i = 0; i < n; i++) s->data[i] = (uint16_t)(unsigned char)buf[i];
  return s;
}

static TsString str_true = {4, {'t', 'r', 'u', 'e'}};
static TsString str_false = {5, {'f', 'a', 'l', 's', 'e'}};

TsString *tsac_str_from_bool(bool v) { return v ? &str_true : &str_false; }

static TsString str_object_default = {
    15, {'[', 'o', 'b', 'j', 'e', 'c', 't', ' ', 'O', 'b', 'j', 'e', 'c', 't', ']'}};

TsString *tsac_str_from_obj(TsObject *o) {
  const TsClass *cls = o->shape->cls;
  return cls != NULL && cls->to_string != NULL ? cls->to_string(o) : &str_object_default;
}

bool tsac_str_eq(TsString *a, TsString *b) {
  if (a == b) return true;
  if (a->len != b->len) return false;
  return memcmp(a->data, b->data, a->len * sizeof(uint16_t)) == 0;
}

int tsac_str_compare(TsString *a, TsString *b) {
  uint32_t n = a->len < b->len ? a->len : b->len;
  for (uint32_t i = 0; i < n; i++) {
    if (a->data[i] != b->data[i]) return a->data[i] < b->data[i] ? -1 : 1;
  }
  if (a->len == b->len) return 0;
  return a->len < b->len ? -1 : 1;
}

double tsac_str_char_code_at(TsString *s, double pos) {
  double p = tsac_to_integer(pos);
  if (p < 0 || p >= (double)s->len) return NAN;
  return (double)s->data[(size_t)p];
}

TsString tsac_str_empty = {0, {0}};

// ToIntegerOrInfinity of a position, clamped to [0, len]
static uint32_t clamp_pos(double pos, uint32_t len) {
  double p = tsac_to_integer(pos);
  if (p < 0) return 0;
  return p > (double)len ? len : (uint32_t)p;
}

static TsString *substring(TsString *s, uint32_t from, uint32_t to) {
  if (from >= to) return &tsac_str_empty;
  if (from == 0 && to == s->len) return s;
  TsString *r = tsac_str_alloc(to - from);
  memcpy(r->data, s->data + from, (size_t)(to - from) * sizeof(uint16_t));
  return r;
}

TsString *tsac_str_char_at(TsString *s, double pos) {
  double p = tsac_to_integer(pos);
  if (p < 0 || p >= (double)s->len) return &tsac_str_empty;
  return substring(s, (uint32_t)p, (uint32_t)p + 1);
}

TsString *tsac_str_substring(TsString *s, double start, double end) {
  uint32_t a = clamp_pos(start, s->len);
  uint32_t b = clamp_pos(end, s->len);
  return a < b ? substring(s, a, b) : substring(s, b, a);
}

TsString *tsac_str_slice(TsString *s, double start, double end) {
  return substring(s, tsac_relative_pos(start, s->len), tsac_relative_pos(end, s->len));
}

// StringIndexOf: the first position at or after from where search occurs, or -1
static int64_t index_of(TsString *s, TsString *search, uint32_t from) {
  for (uint64_t i = from; i + search->len <= s->len; i++) {
    if (memcmp(s->data + i, search->data, (size_t)search->len * sizeof(uint16_t)) == 0) return (int64_t)i;
  }
  return -1;
}

bool tsac_str_starts_with(TsString *s, TsString *search, double pos) {
  uint32_t start = clamp_pos(pos, s->len);
  if ((uint64_t)start + search->len > s->len) return false;
  return memcmp(s->data + start, search->data, (size_t)search->len * sizeof(uint16_t)) == 0;
}

bool tsac_str_includes(TsString *s, TsString *search, double pos) {
  return index_of(s, search, clamp_pos(pos, s->len)) >= 0;
}

double tsac_str_index_of(TsString *s, TsString *search, double pos) {
  return (double)index_of(s, search, clamp_pos(pos, s->len));
}

TsString *tsac_str_repeat(TsString *s, double count) {
  double n = tsac_to_integer(count);
  if (n < 0 || n == INFINITY) {
    // V8's message shows the count as given, before ToIntegerOrInfinity
    char num[32];
    char msg[64];
    num[tsac_format_number(count, num)] = '\0';
    snprintf(msg, sizeof msg, "Invalid count value: %s", num);
    tsac_throw("RangeError", msg);
  }
  if (n == 0 || s->len == 0) return &tsac_str_empty;
  if (n * (double)s->len > (double)TSAC_STR_MAX_LEN) tsac_throw("RangeError", "Invalid string length");
  uint32_t times = (uint32_t)n;
  TsString *r = tsac_str_alloc((uint64_t)times * s->len);
  for (uint32_t i = 0; i < times; i++) {
    memcpy(r->data + (size_t)i * s->len, s->data, (size_t)s->len * sizeof(uint16_t));
  }
  return r;
}

TsString *tsac_str_from_char_code(double code) {
  // ToUint16: NaN and infinities become 0; other values are truncated and taken modulo 2^16
  double m = isfinite(code) ? fmod(trunc(code), 65536.0) : 0;
  if (m < 0) m += 65536.0;
  TsString *r = tsac_str_alloc(1);
  r->data[0] = (uint16_t)m;
  return r;
}
