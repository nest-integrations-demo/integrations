export function bearer(token: string) {
  if (!token) throw new Error("Missing token.");
  return { authorization: "Bearer " + token };
}
