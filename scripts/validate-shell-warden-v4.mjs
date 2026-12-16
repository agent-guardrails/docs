#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
if (require("ajv/package.json").version !== "8.17.1") throw new Error("Ajv 8.17.1 is required");
const Ajv2020 = require("ajv/dist/2020");
const json = p => JSON.parse(fs.readFileSync(path.join(root, p), "utf8"));
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(json("schemas/shell-warden.config.v4.schema.json"));
const fixtures = json("schemas/fixtures/shell-warden.config.v4/manifest.json").fixtures;
for (const fixture of fixtures) {
  const accepted = validate(json(`schemas/fixtures/shell-warden.config.v4/${fixture.path}`));
  if (accepted !== (fixture.schemaValid ?? fixture.valid))
    throw new Error(`${fixture.path}: ${JSON.stringify(validate.errors)}`);
}
console.log(`Validated ${fixtures.length} v4 configuration vectors`);
