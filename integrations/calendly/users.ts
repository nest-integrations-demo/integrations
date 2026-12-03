export function listUsers(token: string) {
  return calendlyGet("/users/me", token);
}
export function listMemberships(token: string) {
  return calendlyGet("/organization_memberships", token);
}
