#include "internal.h"

// The Encode and Decode abstract operations of ECMA-262 (19.2.6), after QuickJS's js_global_encodeURI
// and js_global_decodeURI.

static _Noreturn void uri_malformed(void) { throw("URIError", "URI malformed"); }

static bool uri_in_set(uint16_t c, const char *set) {
  return c < 0x80 && c != 0 && strchr(set, (char)c) != NULL;
}

static bool uri_unreserved(uint16_t c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') ||
         uri_in_set(c, "-_.!~*'()");
}

static int hex_value(uint16_t c) {
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

static TsString *uri_encode(TsString *s, const char *extra) {
  uint16_t *out = gc_alloc(((size_t)s->len * 9 + 1) * sizeof(uint16_t), false);
  size_t n = 0;
  uint32_t i = 0;
  while (i < s->len) {
    uint16_t c = s->data[i];
    if (uri_unreserved(c) || uri_in_set(c, extra)) {
      out[n++] = c;
      i++;
      continue;
    }
    if (c >= 0xDC00 && c <= 0xDFFF) uri_malformed();
    uint32_t cp = c;
    i++;
    if (c >= 0xD800 && c <= 0xDBFF) {
      if (i >= s->len || s->data[i] < 0xDC00 || s->data[i] > 0xDFFF) uri_malformed();
      cp = 0x10000 + (((uint32_t)c - 0xD800) << 10) + (s->data[i] - 0xDC00);
      i++;
    }
    char buf[4];
    size_t len = put_utf8(cp, buf);
    for (size_t k = 0; k < len; k++) {
      unsigned char b = (unsigned char)buf[k];
      out[n++] = '%';
      out[n++] = (uint16_t) "0123456789ABCDEF"[b >> 4];
      out[n++] = (uint16_t) "0123456789ABCDEF"[b & 15];
    }
  }
  TsString *r = str_alloc(n);
  memcpy(r->data, out, n * sizeof(uint16_t));
  return r;
}

// Reads the escape "%XX" at s[i]. Throws when it is not one.
static unsigned uri_byte(TsString *s, uint32_t i) {
  if ((uint64_t)i + 2 >= s->len) uri_malformed();
  if (s->data[i] != '%') uri_malformed();
  int hi = hex_value(s->data[i + 1]);
  int lo = hex_value(s->data[i + 2]);
  if (hi < 0 || lo < 0) uri_malformed();
  return (unsigned)(hi * 16 + lo);
}

static TsString *uri_decode(TsString *s, const char *preserve) {
  uint16_t *out = gc_alloc(((size_t)s->len + 1) * sizeof(uint16_t), false);
  size_t n = 0;
  uint32_t i = 0;
  while (i < s->len) {
    uint16_t c = s->data[i];
    if (c != '%') {
      out[n++] = c;
      i++;
      continue;
    }
    uint32_t start = i;
    unsigned b = uri_byte(s, i);
    i += 3;
    if (b < 0x80) {
      if (uri_in_set((uint16_t)b, preserve)) {
        for (uint32_t k = start; k < i; k++) out[n++] = s->data[k];
      } else {
        out[n++] = (uint16_t)b;
      }
      continue;
    }
    int extra = b >= 0xF0 && b < 0xF8 ? 3 : b >= 0xE0 ? (b < 0xF0 ? 2 : -1) : b >= 0xC0 ? 1 : -1;
    if (extra < 0) uri_malformed();
    uint32_t cp = b & (0x3F >> extra);
    for (int k = 0; k < extra; k++) {
      unsigned cb = uri_byte(s, i);
      if ((cb & 0xC0) != 0x80) uri_malformed();
      cp = (cp << 6) | (cb & 0x3F);
      i += 3;
    }
    static const uint32_t min_cp[] = {0, 0x80, 0x800, 0x10000};
    if (cp < min_cp[extra] || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) uri_malformed();
    if (cp >= 0x10000) {
      out[n++] = (uint16_t)(0xD800 + ((cp - 0x10000) >> 10));
      out[n++] = (uint16_t)(0xDC00 + ((cp - 0x10000) & 0x3FF));
    } else {
      out[n++] = (uint16_t)cp;
    }
  }
  TsString *r = str_alloc(n);
  memcpy(r->data, out, n * sizeof(uint16_t));
  return r;
}

TsString *zelk_encode_uri(TsString *s) { return uri_encode(s, ";/?:@&=+$,#"); }
TsString *zelk_encode_uri_component(TsString *s) { return uri_encode(s, ""); }
TsString *zelk_decode_uri(TsString *s) { return uri_decode(s, ";/?:@&=+$,#"); }
TsString *zelk_decode_uri_component(TsString *s) { return uri_decode(s, ""); }
