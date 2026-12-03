import { calendlyGet } from "./client.ts";
export async function eachPage(token: string, path: string) {
  let next = path;
  const rows = [];
  while (next) {
    const page = await calendlyGet(next, token);
    rows.push(...(page.collection ?? []));
    next = page.pagination?.next_page ?? "";
  }
  return rows;
}
