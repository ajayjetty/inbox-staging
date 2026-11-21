// Write the API description and its reference page from the server's own list of addresses.
//   npm run api-docs
import { mkdirSync, writeFileSync } from "node:fs";
process.env.INBOX_SECRET ||= "not-used-for-docs";
const { buildSpec, buildReference } = await import("../src/server/apiSpec");
mkdirSync("docs/api", { recursive: true });
writeFileSync("docs/api/openapi.json", JSON.stringify(buildSpec(), null, 2) + "\n");
writeFileSync("docs/api/README.md", buildReference() + "\n");
console.log("Wrote docs/api/openapi.json and docs/api/README.md");
process.exit(0);
