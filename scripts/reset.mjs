// Deletes the local database and uploaded files. The next `npm run dev`
// re-creates them with the demo data. Stop the app first.
// Data lives in ..\FirmFlow-data (beside this project) unless FIRMFLOW_DATA_DIR is set.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(new URL(".", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"), "..");
const dataDir = process.env.FIRMFLOW_DATA_DIR || path.resolve(root, "..", "FirmFlow-data");
fs.rmSync(dataDir, { recursive: true, force: true });
// Older builds kept data inside the project; clear that too so it isn't copied back.
fs.rmSync(path.join(root, "data"), { recursive: true, force: true });
console.log(`FirmFlow data reset (${dataDir}). Start the app again (npm run dev) to re-seed.`);
