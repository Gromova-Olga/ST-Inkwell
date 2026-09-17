import assert from "node:assert/strict";
import test from "node:test";
import { getNextPrefixNumberFromEntries } from "../modules/chronicle/prefixNumberCore.js";

test("finds the maximum number for one prefix only", () => {
    const entries = {
        1: { comment: "Arc 1: Beginning" },
        2: { comment: "Arc 3 - Middle" },
        3: { comment: "Arc 8 — Finale" },
        4: { comment: "Chapter 99: Separate" },
    };
    assert.equal(getNextPrefixNumberFromEntries(entries, "Arc"), 9);
});

test("keeps English and Russian prefix types separate", () => {
    const entries = {
        1: { comment: "Chapter 1" },
        2: { comment: "Chapter 5" },
        3: { comment: "Arc 20" },
        4: { comment: "Арка 7" },
        5: { comment: "Глава 3" },
    };
    assert.equal(getNextPrefixNumberFromEntries(entries, "Chapter"), 6);
    assert.equal(getNextPrefixNumberFromEntries(entries, "Arc"), 21);
    assert.equal(getNextPrefixNumberFromEntries(entries, "Арка"), 8);
    assert.equal(getNextPrefixNumberFromEntries(entries, "Глава"), 4);
});

test("returns one when the requested prefix is absent", () => {
    assert.equal(getNextPrefixNumberFromEntries({ 1: { comment: "Arc 4" } }, "Chapter"), 1);
});
