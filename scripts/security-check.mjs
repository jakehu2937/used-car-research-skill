import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const required = [
  "SKILL.md",
  "README.md",
  "package.json",
  "dashboard/src/App.tsx",
  "src/server/index.ts",
  "src/shared/valuation.ts",
  "tests/valuation.test.ts",
];

for (const path of required) {
  if (!existsSync(path)) throw new Error(`Missing required project file: ${path}`);
}

const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8" },
)
  .trim()
  .split("\n")
  .filter(Boolean)
  .filter((path) => !path.endsWith("package-lock.json"));

const secretPatterns = [
  /MARKETCHECK_API_KEY\s*=\s*['"]?[A-Za-z0-9_-]{8,}/,
  /api_key=[A-Za-z0-9_-]{8,}/,
  /sk-[A-Za-z0-9_-]{20,}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
];

for (const path of files) {
  const content = readFileSync(path, "utf8");
  for (const pattern of secretPatterns) {
    if (pattern.test(content)) throw new Error(`Potential secret found in ${path}`);
  }
}

for (const ignored of [".env", "data/test.sqlite", "reports/private.json"]) {
  const result = execFileSync("git", ["check-ignore", "-q", ignored], {
    stdio: "ignore",
  });
  if (result !== undefined) continue;
}

console.log(`Security check passed: ${files.length} project files scanned.`);
