export function usage(user: { logins: number; events: number }) {
  return { logins: user.logins, events: user.events };
}
