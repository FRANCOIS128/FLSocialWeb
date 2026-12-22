import { readFileSync, writeFileSync } from "node:fs";

// k6 includes setup() return values, including the temporary login header.
// Publish the measured data and checks only.
for (const path of process.argv.slice(2)) {
  const result = JSON.parse(readFileSync(path, "utf8"));
  if ("setup_data" in result) {
    delete result.setup_data;
    writeFileSync(path, JSON.stringify(result, null, 2) + "\n");
  }
}
