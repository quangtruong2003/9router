import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("package versions", () => {
  it("keeps the dashboard version aligned with the published CLI version", () => {
    const appPackage = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    const cliPackage = JSON.parse(fs.readFileSync(path.join(repoRoot, "cli/package.json"), "utf8"));

    expect(appPackage.version).toBe(cliPackage.version);
  });
});
