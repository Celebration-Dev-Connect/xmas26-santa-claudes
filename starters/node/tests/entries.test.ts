import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../src/db.ts";
import { addEntry, listEntries } from "../src/entries.ts";

describe("saved data (FR-015a)", () => {
  it("survives closing and reopening the local database", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "starter-db-")), "pglite");

    const first = await openDb(undefined, dir);
    await addEntry(first.db, "Ana", "Still here after a restart");
    await first.close();

    const second = await openDb(undefined, dir);
    const entries = await listEntries(second.db);
    await second.close();

    expect(entries.map((e) => e.message)).toEqual(["Still here after a restart"]);
  });

  it("refuses an empty message", async () => {
    const { db, close } = await openDb(undefined, "memory://");
    await expect(addEntry(db, "Ana", "   ")).rejects.toThrow("Write a message first.");
    await close();
  });
});
