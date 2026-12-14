#include "internal.h"

int main(int argc, char **argv) {
  tsac_host_init(argc, argv);
  GC_INIT();
  GC_set_warn_proc(GC_ignore_warn_proc);
  tsac_install_stack_overflow_handler();
  tsac_main();
  tsac_out_flush();
  return 0;
}
