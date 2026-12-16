#include "internal.h"

static TsString str_symbol_open = {7, {'S', 'y', 'm', 'b', 'o', 'l', '('}};
static TsString str_symbol_close = {1, {')'}};

static TsSymbol *sym_alloc(TsString *description) {
  TsSymbol *s = gc_alloc(sizeof(TsSymbol), true);
  s->description = description;
  return s;
}

TsSymbol *zelk_sym_anon(void) { return sym_alloc(NULL); }

TsSymbol *zelk_sym_new(TsString *description) { return sym_alloc(description); }

// The GlobalSymbolRegistry of ECMA-262 20.4.2.2 (Symbol.for): a symbol is registered under its description.
static TsMap *registry;

TsSymbol *zelk_sym_for(TsString *key) {
  if (registry == NULL) registry = zelk_map_new(true);
  TsMapKey k = {.str = key};
  if (zelk_map_has(registry, k)) return zelk_map_get(registry, k).u.sym;
  TsSymbol *s = sym_alloc(key);
  registry = zelk_map_set(registry, k, (TsValue){ZELK_TAG_SYMBOL, {.sym = s}});
  return s;
}

TsString *zelk_sym_description(TsSymbol *s) { return s->description; }

// SymbolDescriptiveString (ECMA-262 20.4.3.3.1).
TsString *zelk_str_from_sym(TsSymbol *s) {
  TsString *d = s->description == NULL ? &str_empty : s->description;
  return zelk_str_concat(zelk_str_concat(&str_symbol_open, d), &str_symbol_close);
}
