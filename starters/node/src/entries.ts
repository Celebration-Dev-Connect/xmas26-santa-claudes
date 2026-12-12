// Saving and reading guestbook entries. A good place to start changing things.

import { desc } from "drizzle-orm";
import type { Db } from "./db.ts";
import { entries, type Entry } from "./schema.ts";

export const MAX_NAME = 60;
export const MAX_MESSAGE = 500;

export async function addEntry(db: Db, name: string, message: string): Promise<Entry> {
  const clean = {
    name: name.trim().slice(0, MAX_NAME) || "Anonymous",
    message: message.trim().slice(0, MAX_MESSAGE),
  };
  if (!clean.message) throw new Error("Write a message first.");
  const [row] = await db.insert(entries).values(clean).returning();
  return row!;
}

/** The newest entries first. */
export async function listEntries(db: Db, limit = 20): Promise<Entry[]> {
  return db.select().from(entries).orderBy(desc(entries.createdAt), desc(entries.id)).limit(limit);
}
