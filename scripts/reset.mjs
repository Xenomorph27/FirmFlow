// Deletes the local database and uploaded files. The next `npm run dev`
// re-creates them with the fictional seed data. Stop the app first.
import fs from "node:fs";

fs.rmSync(new URL("../data", import.meta.url), { recursive: true, force: true });
console.log("FirmFlow data reset. Start the app again (npm run dev) to re-seed.");
