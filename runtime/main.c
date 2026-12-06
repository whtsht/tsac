// tsac runtime: the entry point of a compiled program
#include "internal.h"

int main(int argc, char **argv) {
  tsac_host_init(argc, argv);
  GC_INIT();
  // Collector warnings (e.g. about large allocations) would add output a JavaScript program does not produce
  GC_set_warn_proc(GC_ignore_warn_proc);
  // After GC_INIT, which may install SIGSEGV handlers of its own while it probes memory
  tsac_install_stack_overflow_handler();
  tsac_main();
  tsac_out_flush();
  return 0;
}
