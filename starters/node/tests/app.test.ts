import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.ts";
import { openDb } from "../src/db.ts";
import { theme } from "../src/theme.ts";

let opened: Awaited<ReturnType<typeof openDb>>;
beforeAll(async () => {
  opened = await openDb(undefined, "memory://");
});
afterAll(async () => {
  await opened.close();
});

describe("starter app", () => {
  it("serves the hello page at / (the Launchpad health check)", async () => {
    const res = await request(createApp(opened.db)).get("/");
    // Only checks that the page works, so you can change every word on it.
    expect(res.status).toBe(200);
    expect(res.type).toBe("text/html");
  });

  it("serves JSON at /api/hello", async () => {
    const res = await request(createApp(opened.db)).get("/api/hello");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ message: theme.greeting });
  });

  it("saves a guestbook entry from the form and shows it", async () => {
    const app = createApp(opened.db);
    const post = await request(app).post("/entries").type("form").send({ name: "Ana", message: "Merry Christmas" });
    expect(post.status).toBe(303);
    const page = await request(app).get("/");
    expect(page.text).toContain("Merry Christmas");
    const api = await request(app).get("/api/entries");
    expect(api.body[0]).toMatchObject({ name: "Ana", message: "Merry Christmas" });
  });
});
