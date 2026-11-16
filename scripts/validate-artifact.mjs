import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const projectRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const workerPath = resolve(projectRoot, "dist/server/index.js");
const manifestPath = resolve(projectRoot, "dist/.openai/hosting.json");

const [source, manifest] = await Promise.all([
  readFile(workerPath, "utf8"),
  readFile(manifestPath, "utf8"),
]);
JSON.parse(manifest);

// A data URL forces ESM parsing even though the generated output has no package.json.
const moduleUrl = `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const workerModule = await import(moduleUrl);
assert.equal(
  typeof workerModule.default?.fetch,
  "function",
  `${pathToFileURL(workerPath)} must export default.fetch`,
);

for (const path of ["/", "/app", "/app/admin", "/app/subscription", "/privacy", "/staff", "/wiki", "/wiki/start", "/g/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "/invite/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"]) {
  for (const method of ["GET", "HEAD"]) {
    const response = await workerModule.default.fetch(
      new Request(`https://tap.deo-core.codes${path}`, { method }),
      {},
      {},
    );
    assert.equal(response.status, 200, `${method} ${path} must serve the application`);
    assert.match(response.headers.get("content-type"), /^text\/html/);
    if (method === "HEAD") assert.equal(await response.text(), "");
  }
}
const missing = await workerModule.default.fetch(new Request("https://tap.deo-core.codes/not-a-page"), {}, {});
assert.equal(missing.status, 404, "Unknown routes must remain 404");

console.log("Artifact is valid ESM; public application routes serve GET and HEAD");
