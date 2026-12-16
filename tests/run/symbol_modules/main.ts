import { GET_MATCH_RESULT, HANDLER_PARTS, PATH_ERROR } from "./constants";
import { Child, Request } from "./request";

const requests: Request[] = [new Request("a/b/c"), new Child("x/y")];
for (const r of requests) console.log(r[GET_MATCH_RESULT].length, r[GET_MATCH_RESULT].join(","));

try {
  new Request("p").fail();
} catch (e) {
  console.log(e === PATH_ERROR, e === HANDLER_PARTS);
}
console.log(HANDLER_PARTS === Symbol.for("hono.handlerParts"), HANDLER_PARTS.description);
