// Starts the app on $PORT (the Launchpad sets it to 8080). This is the one contract that matters.

import { createApp } from "./app.ts";
import { openDb } from "./db.ts";

const port = Number(process.env.PORT ?? 8080);
const { db, kind } = await openDb();

createApp(db).listen(port, () => {
  const where = kind === "local" ? "the built-in local database (./.data)" : "your team's database";
  console.log(`Listening on http://localhost:${port}, using ${where}`);
});
