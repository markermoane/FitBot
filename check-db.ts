import { db } from "./src/db.ts";

const result = await db.execute(
  "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
);

console.log(result.rows.map(row => row.name));

await db.close();
