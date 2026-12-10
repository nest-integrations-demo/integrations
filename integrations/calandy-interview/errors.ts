export function explain(status: number) {
  if (status === 401) return "The token was rejected.";
  if (status === 429) return "Wait and retry the GET.";
  return "The call failed.";
}
