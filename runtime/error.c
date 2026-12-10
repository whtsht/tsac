// tsac runtime: uncaught exceptions, internal errors and stack overflow
#include "internal.h"

#include <signal.h>
#include <sys/resource.h>
#include <unistd.h>

// ---- Uncaught exceptions ----

_Noreturn void tsac_throw(const char *kind, const char *message) {
  tsac_out_flush();
  fprintf(stderr, "error: Uncaught %s: %s\n", kind, message);
  exit(1);
}

_Noreturn void tsac_throw_error(TsString *message) {
  tsac_out_flush();
  // V8 prints only the name of an Error whose message is empty
  if (message == NULL || message->len == 0) {
    fprintf(stderr, "error: Uncaught Error\n");
  } else {
    size_t len;
    char *text = tsac_utf8_encode(message, &len);
    fprintf(stderr, "error: Uncaught Error: %s\n", text);
  }
  exit(1);
}

_Noreturn void tsac_throw_object(TsObject *o) {
  tsac_out_flush();
  fprintf(stderr, "error: Uncaught %s\n", o->shape->cls->name);
  exit(1);
}

// ---- Internal errors ----

_Noreturn void tsac_internal_error(const char *what) {
  tsac_out_flush();
  fprintf(stderr, "tsac: internal error: %s\n", what);
  abort();
}

_Noreturn void tsac_unreachable(void) { tsac_internal_error("no case of an exhaustive switch matched"); }

// ---- Stack overflow ----
// V8 throws "RangeError: Maximum call stack size exceeded" when the stack is exhausted. A stack
// overflow in the native program is a SIGSEGV at an address below the stack; the handler runs on an
// alternate signal stack and reports the same uncaught exception. The handler ends the process
// because nothing can catch the exception (try/catch is not supported). The maximum depth differs
// from V8's, which depends on V8's frame sizes.

// Address near the start of the main thread's stack, and the lowest address the stack may grow to
// (NULL when the stack size is unlimited)
static uintptr_t stack_top;
static uintptr_t stack_bottom;
static char alt_stack[65536];

static void on_segv(int sig, siginfo_t *info, void *context) {
  (void)sig;
  (void)context;
  uintptr_t addr = (uintptr_t)info->si_addr;
  // The guard area below the stack is at most a few pages; 1 MiB of margin covers large frames
  if (addr < stack_top && (stack_bottom == 0 || addr + (1u << 20) >= stack_bottom)) {
    // Only async-signal-safe functions: tsac_out_flush and the message use write(2)
    tsac_out_flush();
    static const char msg[] = "error: Uncaught RangeError: Maximum call stack size exceeded\n";
    ssize_t n = write(2, msg, sizeof msg - 1);
    (void)n;
    _exit(1);
  }
  // Any other fault is a bug in tsac: the default action reports it when the instruction runs again
  signal(SIGSEGV, SIG_DFL);
}

void tsac_install_stack_overflow_handler(void) {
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
    fputs("tsac: cannot install the stack overflow handler\n", stderr);
    exit(2);
  }
}
