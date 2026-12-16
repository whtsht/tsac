#include "internal.h"

#include <signal.h>
#include <sys/resource.h>
#include <unistd.h>

TsHandler *zelk_handler;

typedef struct TsError {
  TsObject base;
  TsString *message;
  TsShape shape;
  TsClass cls;
} TsError;

static TsString str_colon_space = {2, {':', ' '}};

static bool has_message(TsError *e) { return e->message != NULL && e->message->len != 0; }

static TsString *error_to_string(TsObject *o) {
  TsError *e = (TsError *)o;
  TsString *name = utf8_decode((const unsigned char *)e->cls.name, strlen(e->cls.name), false);
  if (!has_message(e)) return name;
  return zelk_str_concat(zelk_str_concat(name, &str_colon_space), e->message);
}

static TsValue error_value(const char *kind, TsString *message) {
  TsError *e = gc_alloc(sizeof(TsError), true);
  e->cls.name = kind;
  e->cls.base = NULL;
  e->cls.vtable = NULL;
  e->cls.to_string = error_to_string;
  e->shape.count = 0;
  e->shape.fields = NULL;
  e->shape.cls = &e->cls;
  e->base.shape = &e->shape;
  e->message = message;
  return zelk_box_obj(&e->base);
}

// Whether cls is the class Error of src/prelude/regexp.ts or derives from it.
static bool is_error_class(const TsClass *cls) {
  for (; cls != NULL; cls = cls->base) {
    if (cls->base == NULL)
      return strcmp(cls->name, "Error") == 0 && cls->to_string != NULL && cls->to_string != error_to_string;
  }
  return false;
}

static void print_uncaught(TsValue v) {
  if (v.tag == ZELK_TAG_OBJECT && v.u.obj->shape->cls != NULL) {
    const TsClass *cls = v.u.obj->shape->cls;
    if (is_error_class(cls)) {
      size_t len;
      fprintf(stderr, "error: Uncaught %s\n", utf8_encode(cls->to_string(v.u.obj), &len));
    } else if (cls->to_string == error_to_string && has_message((TsError *)v.u.obj)) {
      size_t len;
      char *text = utf8_encode(((TsError *)v.u.obj)->message, &len);
      fprintf(stderr, "error: Uncaught %s: %s\n", cls->name, text);
    } else {
      fprintf(stderr, "error: Uncaught %s\n", cls->name);
    }
    return;
  }
  size_t len;
  switch (v.tag) {
  case ZELK_TAG_UNDEFINED:
  case ZELK_TAG_NULL:
  case ZELK_TAG_NUMBER:
  case ZELK_TAG_BOOLEAN:
    fprintf(stderr, "error: Uncaught %s\n", utf8_encode(zelk_str_from_val(v), &len));
    return;
  case ZELK_TAG_STRING:
    fprintf(stderr, "error: Uncaught \"%s\"\n", utf8_encode(v.u.str, &len));
    return;
  case ZELK_TAG_SYMBOL:
    fprintf(stderr, "error: Uncaught %s\n", utf8_encode(zelk_str_from_sym(v.u.sym), &len));
    return;
  default:
    fprintf(stderr, "error: Uncaught %s\n", utf8_encode(zelk_typeof(v), &len));
  }
}

_Noreturn void zelk_throw_value(TsValue v) {
  TsHandler *h = zelk_handler;
  if (h == NULL) {
    out_flush();
    print_uncaught(v);
    exit(1);
  }
  zelk_handler = h->prev;
  h->value = v;
  longjmp(h->buf, 1);
}

// The function that src/prelude/regexp.ts registers. It makes an instance of the program's Error class with a
// name and a message, as QuickJS's JS_ThrowError makes an object whose prototype inherits from
// Error.prototype. It is NULL in a program that does not use Error, which cannot tell its errors from
// instances of Error.
static TsFunc *native_error;

void zelk_register_native_error(TsFunc *make) { native_error = make; }

static _Noreturn void throw(const char *kind, const char *message) {
  TsString *text = utf8_decode((const unsigned char *)message, strlen(message), false);
  if (native_error == NULL) zelk_throw_value(error_value(kind, text));
  TsString *name = utf8_decode((const unsigned char *)kind, strlen(kind), false);
  TsObject *e =
      ((TsObject * (*)(TsFunc *, TsString *, TsString *)) native_error->fn)(native_error, name, text);
  zelk_throw_value(zelk_box_obj(e));
}

static _Noreturn void internal_error(const char *what) {
  out_flush();
  fprintf(stderr, "zelk: internal error: %s\n", what);
  abort();
}

_Noreturn void zelk_unreachable(void) { internal_error("no case of an exhaustive switch matched"); }

static uintptr_t stack_top;
static uintptr_t stack_bottom;
static char alt_stack[65536];

static void on_segv(int sig, siginfo_t *info, void *context) {
  (void)sig;
  (void)context;
  uintptr_t addr = (uintptr_t)info->si_addr;
  if (addr < stack_top && (stack_bottom == 0 || addr + (1u << 20) >= stack_bottom)) {
    out_flush();
    static const char msg[] = "error: Uncaught RangeError: Maximum call stack size exceeded\n";
    ssize_t n = write(2, msg, sizeof msg - 1);
    (void)n;
    _exit(1);
  }
  signal(SIGSEGV, SIG_DFL);
}

static void install_stack_overflow_handler(void) {
  char here;
  stack_top = (uintptr_t)&here;
  struct rlimit rl;
  if (getrlimit(RLIMIT_STACK, &rl) == 0 && rl.rlim_cur != RLIM_INFINITY && rl.rlim_cur < stack_top) {
    stack_bottom = stack_top - (uintptr_t)rl.rlim_cur;
  }
  stack_t ss;
  ss.ss_sp = alt_stack;
  ss.ss_size = sizeof alt_stack;
  ss.ss_flags = 0;
  struct sigaction sa;
  memset(&sa, 0, sizeof sa);
  sa.sa_sigaction = on_segv;
  sa.sa_flags = SA_SIGINFO | SA_ONSTACK;
  sigemptyset(&sa.sa_mask);
  if (sigaltstack(&ss, NULL) != 0 || sigaction(SIGSEGV, &sa, NULL) != 0) {
    fputs("zelk: cannot install the stack overflow handler\n", stderr);
    exit(2);
  }
}
