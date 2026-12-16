import { GET_MATCH_RESULT, PATH_ERROR } from "./constants";

export class Request {
  path: string;
  constructor(path: string) {
    this.path = path;
  }
  get [GET_MATCH_RESULT](): string[] {
    return this.path.split("/");
  }
  fail(): void {
    throw PATH_ERROR;
  }
}

export class Child extends Request {
  override get [GET_MATCH_RESULT](): string[] {
    return ["child"];
  }
}
