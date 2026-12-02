import "server-only";
import { createDatabase } from "@english/database";
import { serverEnv } from "./env";

let database: ReturnType<typeof createDatabase> | undefined;

/** Auth.js (users, sessions, sign-in tokens) and the Architecture Control Center only. Lesson data always goes through the API. */
export const db = () =>
  (database ??= createDatabase(serverEnv().DATABASE_URL, { max: 5, applicationName: "dashboard" })).db;
