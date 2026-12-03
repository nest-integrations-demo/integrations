export async function calendlyGet(path: string, token: string) {
  const response = await fetch("https://api.calendly.com" + path, {
    method: "GET",
    headers: { authorization: "Bearer " + token, accept: "application/json" },
  });
  if (response.status === 429) throw new Error("Calendly rate limited the call.");
  if (!response.ok) throw new Error("Calendly returned " + response.status);
  return response.json();
}
