// Yig'ishdan oldin (npm prebuild): versiya raqami va public/version.json.
// Ochiq tab o'z NEXT_PUBLIC_BUILD_ID sini /version.json bilan solishtiradi -
// farq bo'lsa «yangi versiya chiqdi» banneri chiqadi (components/update-banner.tsx).
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

let sha = "";
try {
  sha = execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
} catch {
  // git yo'q (masalan, Docker ichida) - vaqtning o'zi yetadi
}
const version = `${Date.now().toString(36)}${sha ? `-${sha}` : ""}`;
const notes = JSON.parse(readFileSync("src/release-notes.json", "utf8")).slice(0, 30);

mkdirSync("public", { recursive: true });
writeFileSync(".build-id", version);
writeFileSync("public/version.json", JSON.stringify({ version, builtAt: new Date().toISOString(), notes }));
console.log("version.json:", version);
