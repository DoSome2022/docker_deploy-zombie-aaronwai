import { cookies } from "next/headers";
import { userByToken } from "./db.mjs";

export async function currentUser() {
  const jar = await cookies();
  return await userByToken(jar.get("aw_session")?.value || "");
}

export async function sessionToken() {
  const jar = await cookies();
  return jar.get("aw_session")?.value || "";
}
