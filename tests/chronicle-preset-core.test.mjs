import assert from "node:assert/strict";
import test from "node:test";
import { buildMultiPresetPrompt, getPresetSaveConfig, getUniqueTitle, parseChronicleResults } from "../modules/chronicle/presetCore.js";

test("preset save configuration falls back for old presets", () => {
    assert.deepEqual(getPresetSaveConfig({ id: "old" }, { status: "constant", generateKeys: true }), {
        lorebook: "",
        status: "constant",
        generateKeys: true,
        prefixType: "",
        titleMode: "dynamic",
        staticTitle: "",
    });
});

test("preset save configurations remain independent", () => {
    const arc = getPresetSaveConfig({ save: { lorebook: "Book A", status: "selective", generateKeys: true, prefixType: "Arc" } });
    const relation = getPresetSaveConfig({ save: { lorebook: "Book B", status: "constant", generateKeys: false, titleMode: "static", staticTitle: "4.1 [RELATIONSHIP CURRENT]" } });
    assert.equal(arc.lorebook, "Book A");
    assert.equal(arc.prefixType, "Arc");
    assert.equal(relation.lorebook, "Book B");
    assert.equal(relation.generateKeys, false);
    assert.equal(relation.staticTitle, "4.1 [RELATIONSHIP CURRENT]");
});

test("explicit result markers map results by preset ID rather than position", () => {
    const results = parseChronicleResults(`=== ENTRY: relationship ===
TITLE: ignored
CONTENT:
Relation text
=== ENTRY: arc ===
TITLE: Red Laugh
CONTENT:
Arc text
KEYWORDS: red, laugh`, ["arc", "relationship"]);
    assert.deepEqual(results, [
        { presetId: "relationship", title: "ignored", content: "Relation text", keys: [] },
        { presetId: "arc", title: "Red Laugh", content: "Arc text", keys: ["red", "laugh"] },
    ]);
});

test("legacy entry boundaries fall back to selected preset order", () => {
    const results = parseChronicleResults("First\n=== ENTRY BOUNDARY ===\nSecond", ["one", "two"]);
    assert.deepEqual(results.map(({ presetId, content }) => ({ presetId, content })), [
        { presetId: "one", content: "First" },
        { presetId: "two", content: "Second" },
    ]);
});

test("static title conflicts receive the next numeric suffix", () => {
    const entries = {
        1: { comment: "4.1 [RELATIONSHIP CURRENT]" },
        2: { comment: "4.1 [RELATIONSHIP CURRENT] 2" },
    };
    assert.equal(getUniqueTitle("4.1 [RELATIONSHIP CURRENT]", entries), "4.1 [RELATIONSHIP CURRENT] 3");
    assert.equal(getUniqueTitle("Arc 12: 4.1 [RELATIONSHIP CURRENT]", entries), "Arc 12: 4.1 [RELATIONSHIP CURRENT]");
});

test("multi-preset prompt includes stable IDs and per-preset keyword rules", () => {
    const prompt = buildMultiPresetPrompt([
        { id: "arc", prompt: "Summarize", save: { generateKeys: true } },
        { id: "relation", prompt: "Describe", save: { generateKeys: false } },
    ], "en");
    assert.match(prompt, /presetId="arc"/);
    assert.match(prompt, /presetId="relation"/);
    assert.match(prompt, /=== ENTRY: preset_id ===/);
    assert.equal((prompt.match(/Include a final/g) || []).length, 1);
});
