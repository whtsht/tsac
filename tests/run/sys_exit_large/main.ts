// A code given to exit beyond the range of 64-bit integers saturates
// exit: 255
import { exit } from "../../../src/sys.ts";

exit(1e20);
