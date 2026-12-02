"use server";

import { revalidatePath } from "next/cache";
import { setAccess, syncUp } from "../../../lib/architecture/state";
import type { Role } from "../../../lib/viewer";

/** SYNC UP: both actions check the editor's role again on the server (requireAccess inside). */
export async function syncUpAction() {
  const result = await syncUp();
  revalidatePath("/architecture");
  return result;
}

export async function saveAccessAction(roles: Role[]) {
  const result = await setAccess(roles);
  revalidatePath("/architecture");
  return result;
}
