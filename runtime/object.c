// tsac runtime: objects, function values and the cells of shared variables
#include "internal.h"

TsObject *tsac_obj_new(size_t size, const TsShape *shape, bool has_pointers) {
  TsObject *o = tsac_gc_alloc(size, has_pointers);
  o->shape = shape;
  return o;
}

uint32_t tsac_shape_offset(const TsShape *shape, uint32_t name) {
  for (uint32_t i = 0; i < shape->count; i++) {
    if (shape->fields[i].name == name) return shape->fields[i].offset;
  }
  tsac_internal_error("an object does not have a property of its static type");
}

TsFunc *tsac_func_new(size_t size, void (*fn)(void), bool has_pointers) {
  TsFunc *f = tsac_gc_alloc(size, has_pointers);
  f->fn = fn;
  return f;
}

void *tsac_cell_new(size_t size, bool has_pointers) { return tsac_gc_alloc(size, has_pointers); }
