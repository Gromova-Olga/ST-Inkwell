import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("Chronicle exposes the background initializer called by the root module", async () => {
    const source = await readFile(new URL("../modules/chronicle/index.js", import.meta.url), "utf8");
    assert.match(source, /export function initBackground\(\)/);
    assert.match(source, /initAutoChroniclesBackground\(\)/);
});
