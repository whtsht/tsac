#include "internal.h"

#include "quickjs/libregexp.h"

// The regular expression engine is QuickJS's libregexp (runtime/quickjs). It reports the end of a native
// stack through the stack overflow handler of error.c and has no time limit.
int lre_check_stack_overflow(void *opaque, size_t alloca_size) {
  (void)opaque;
  (void)alloca_size;
  return 0;
}

int lre_check_timeout(void *opaque) {
  (void)opaque;
  return 0;
}

void *lre_realloc(void *opaque, void *ptr, size_t size) {
  (void)opaque;
  if (size == 0) {
    free(ptr);
    return NULL;
  }
  return realloc(ptr, size);
}

// Maps the flag letter c to its LRE_FLAG_ bit, or 0 when it is not a flag (ECMA-262 22.2.3.3,
// RegExpInitialize).
static int regexp_flag(uint16_t c) {
  switch (c) {
  case 'd':
    return LRE_FLAG_INDICES;
  case 'g':
    return LRE_FLAG_GLOBAL;
  case 'i':
    return LRE_FLAG_IGNORECASE;
  case 'm':
    return LRE_FLAG_MULTILINE;
  case 's':
    return LRE_FLAG_DOTALL;
  case 'u':
    return LRE_FLAG_UNICODE;
  case 'v':
    return LRE_FLAG_UNICODE_SETS;
  case 'y':
    return LRE_FLAG_STICKY;
  default:
    return 0;
  }
}

static int parse_flags(TsString *flags) {
  int bits = 0;
  for (uint32_t i = 0; i < flags->len; i++) {
    int bit = regexp_flag(flags->data[i]);
    if (bit == 0 || (bits & bit) != 0) bits = -1;
    if (bits < 0) break;
    bits |= bit;
  }
  if (bits >= 0 && (bits & LRE_FLAG_UNICODE) != 0 && (bits & LRE_FLAG_UNICODE_SETS) != 0) bits = -1;
  return bits;
}

// Encodes the pattern as libregexp reads it: in UTF-8, in which a surrogate pair is one code point if the
// pattern is in Unicode mode and two code points otherwise (CESU-8), and a lone surrogate is three bytes.
static char *encode_pattern(TsString *s, bool unicode, size_t *len) {
  char *buf = gc_alloc((size_t)s->len * 3 + 1, false);
  size_t n = 0;
  for (uint32_t i = 0; i < s->len; i++) {
    uint32_t c = s->data[i];
    if (unicode && c >= 0xD800 && c <= 0xDBFF && i + 1 < s->len && s->data[i + 1] >= 0xDC00 &&
        s->data[i + 1] <= 0xDFFF) {
      c = 0x10000 + ((c - 0xD800) << 10) + (s->data[i + 1] - 0xDC00);
      i++;
    }
    n += put_utf8(c, buf + n);
  }
  buf[n] = '\0';
  *len = n;
  return buf;
}

// Compiles the pattern. The result holds the bytecode of libregexp, two bytes in each element of its data.
TsString *zelk_regexp_compile(TsString *source, TsString *flags) {
  int bits = parse_flags(flags);
  if (bits < 0) {
    size_t flags_len;
    char *text = utf8_encode(flags, &flags_len);
    char message[256];
    snprintf(message, sizeof message, "Invalid flags supplied to RegExp constructor '%.100s'", text);
    throw("SyntaxError", message);
  }
  size_t len;
  char *pattern = encode_pattern(source, (bits & (LRE_FLAG_UNICODE | LRE_FLAG_UNICODE_SETS)) != 0, &len);
  char reason[128];
  int code_len;
  uint8_t *code = lre_compile(&code_len, reason, sizeof reason, pattern, len, bits, NULL);
  if (code == NULL) {
    size_t shown_len;
    char *shown = utf8_encode(source, &shown_len);
    char message[512];
    snprintf(message, sizeof message, "Invalid regular expression: /%.200s/: %s", shown, reason);
    throw("SyntaxError", message);
  }
  TsString *s = str_alloc(((uint64_t)code_len + 1) / 2);
  s->data[s->len - 1] = 0;
  memcpy(s->data, code, (size_t)code_len);
  free(code);
  return s;
}

// Finds the first match that starts at or after index (at index for a sticky pattern). The result is empty
// without a match, and otherwise holds the start and end of each capture group, group 0 first, and -1 for
// the two ends of a group that did not take part in the match.
TsArray *zelk_regexp_exec(TsString *code, TsString *input, double index) {
  const uint8_t *bytecode = (const uint8_t *)code->data;
  int groups = lre_get_capture_count(bytecode);
  size_t slots = (size_t)lre_get_alloc_count(bytecode);
  uint8_t **capture = gc_alloc(slots * sizeof(uint8_t *), false);
  const uint8_t *text = (const uint8_t *)input->data;
  int ret = lre_exec(capture, bytecode, text, (int)index, (int)input->len, 1, NULL);
  if (ret < 0) throw("RangeError", "Invalid regular expression: out of memory");
  if (ret == 0) return zelk_arr_new(0, sizeof(double), false, "number");
  TsArray *out = zelk_arr_new((uint32_t)groups * 2, sizeof(double), false, "number");
  for (int i = 0; i < groups * 2; i++) {
    ZELK_ARR_DATA(out, double)[i] = capture[i] == NULL ? -1 : (double)((capture[i] - text) / 2);
  }
  return out;
}
