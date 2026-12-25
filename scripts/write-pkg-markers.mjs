import fs from "node:fs";
import path from "node:path";

fs.mkdirSync(path.join("dist", "esm"), { recursive: true });
fs.mkdirSync(path.join("dist", "cjs"), { recursive: true });
fs.writeFileSync(path.join("dist", "esm", "package.json"), JSON.stringify({ type: "module" }, null, 2) + "\n");
fs.writeFileSync(path.join("dist", "cjs", "package.json"), JSON.stringify({ type: "commonjs" }, null, 2) + "\n");

const cliPath = path.join("dist", "esm", "cli.js");
if (fs.existsSync(cliPath)) {
  const content = fs.readFileSync(cliPath, "utf8");
  if (!content.startsWith("#!")) {
    fs.writeFileSync(cliPath, "#!/usr/bin/env node\n" + content, "utf8");
  }
  try {
    fs.chmodSync(cliPath, 0o755);
  } catch {
    // Windows no-op
  }
}
