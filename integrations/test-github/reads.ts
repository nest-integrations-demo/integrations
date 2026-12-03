import { get } from "./client.ts";
export function read(token: string) {
  return get("/", token);
}
