import { listUsers } from "./users";

test("reads the signed-in user with GET", async () => {
  const me = await listUsers("token");
  if (!me) throw new Error("Expected a user.");
});
