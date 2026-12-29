#!/usr/bin/env node
/* Package extension/ into dist/journal-metrics-pubpeer-<version>.zip */
import { mkdir, readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const extensionDir = path.join(root, "extension");
const manifest = JSON.parse(
  await readFile(path.join(extensionDir, "manifest.json"), "utf8")
);
const outDir = path.join(root, "dist");
await mkdir(outDir, { recursive: true });
const outFile = path.join(
  outDir,
  `journal-metrics-pubpeer-${manifest.version}.zip`
);
try {
  execFileSync("rm", ["-f", outFile]);
  execFileSync(
    "zip",
    ["-r", "-q", outFile, ".", "-x", "*.DS_Store", "-x", "__MACOSX/*"],
    { cwd: extensionDir, stdio: "inherit" }
  );
  console.log("Packaged", outFile);
} catch (err) {
  console.error("Packaging failed:", err.message);
  process.exitCode = 1;
}
