export async function get(path: string, token: string) {
  const response = await fetch(path, {
    method: "GET",
    headers: { authorization: "Bearer " + token },
  });
  if (!response.ok) throw new Error("The call failed.");
  return response.json();
}
