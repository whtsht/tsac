// tsac runtime: conversions between UTF-16 strings and UTF-8
#include "internal.h"

uint32_t tsac_next_code_point(TsString *s, uint32_t *i) {
  uint32_t c = s->data[*i];
  *i += 1;
  if (c >= 0xD800 && c <= 0xDBFF && *i < s->len && s->data[*i] >= 0xDC00 && s->data[*i] <= 0xDFFF) {
    c = 0x10000 + ((c - 0xD800) << 10) + (s->data[*i] - 0xDC00);
    *i += 1;
  } else if (c >= 0xD800 && c <= 0xDFFF) {
    c = 0xFFFD;
  }
  return c;
}

size_t tsac_put_utf8(uint32_t c, char *buf) {
  if (c < 0x80) {
    buf[0] = (char)c;
    return 1;
  }
  if (c < 0x800) {
    buf[0] = (char)(0xC0 | (c >> 6));
    buf[1] = (char)(0x80 | (c & 0x3F));
    return 2;
  }
  if (c < 0x10000) {
    buf[0] = (char)(0xE0 | (c >> 12));
    buf[1] = (char)(0x80 | ((c >> 6) & 0x3F));
    buf[2] = (char)(0x80 | (c & 0x3F));
    return 3;
  }
  buf[0] = (char)(0xF0 | (c >> 18));
  buf[1] = (char)(0x80 | ((c >> 12) & 0x3F));
  buf[2] = (char)(0x80 | ((c >> 6) & 0x3F));
  buf[3] = (char)(0x80 | (c & 0x3F));
  return 4;
}

char *tsac_utf8_encode(TsString *s, size_t *len) {
  char *buf = tsac_gc_alloc((size_t)s->len * 3 + 1, false);
  size_t n = 0;
  uint32_t i = 0;
  while (i < s->len) n += tsac_put_utf8(tsac_next_code_point(s, &i), buf + n);
  buf[n] = '\0';
  *len = n;
  return buf;
}

TsString *tsac_utf8_decode(const unsigned char *b, size_t n, bool strip_bom) {
  uint16_t *out = tsac_gc_alloc((n == 0 ? 1 : n) * sizeof(uint16_t), false);
  size_t len = 0;
  uint32_t cp = 0;
  int needed = 0;
  int seen = 0;
  unsigned lower = 0x80;
  unsigned upper = 0xBF;
  for (size_t i = 0; i < n; i++) {
    unsigned c = b[i];
    if (needed == 0) {
      if (c <= 0x7F) {
        out[len++] = (uint16_t)c;
      } else if (c >= 0xC2 && c <= 0xDF) {
        needed = 1;
        cp = c & 0x1F;
      } else if (c >= 0xE0 && c <= 0xEF) {
        if (c == 0xE0) lower = 0xA0;
        if (c == 0xED) upper = 0x9F;
        needed = 2;
        cp = c & 0xF;
      } else if (c >= 0xF0 && c <= 0xF4) {
        if (c == 0xF0) lower = 0x90;
        if (c == 0xF4) upper = 0x8F;
        needed = 3;
        cp = c & 0x7;
      } else {
        out[len++] = 0xFFFD;
      }
      continue;
    }
    if (c < lower || c > upper) {
      // The byte is not part of the sequence; it is processed again as the start of the next one
      cp = 0;
      needed = 0;
      seen = 0;
      lower = 0x80;
      upper = 0xBF;
      out[len++] = 0xFFFD;
      i--;
      continue;
    }
    lower = 0x80;
    upper = 0xBF;
    cp = (cp << 6) | (c & 0x3F);
    seen++;
    if (seen != needed) continue;
    if (cp >= 0x10000) {
      out[len++] = (uint16_t)(0xD800 + ((cp - 0x10000) >> 10));
      out[len++] = (uint16_t)(0xDC00 + ((cp - 0x10000) & 0x3FF));
    } else {
      out[len++] = (uint16_t)cp;
    }
    cp = 0;
    needed = 0;
    seen = 0;
  }
  if (needed != 0) out[len++] = 0xFFFD;
  size_t from = strip_bom && len > 0 && out[0] == 0xFEFF ? 1 : 0;
  if (len - from > TSAC_STR_MAX_LEN) return NULL;
  TsString *s = tsac_str_alloc(len - from);
  memcpy(s->data, out + from, (len - from) * sizeof(uint16_t));
  return s;
}
