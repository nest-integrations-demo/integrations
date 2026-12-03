export function read(token: string) {
  return get("/", token);
}
