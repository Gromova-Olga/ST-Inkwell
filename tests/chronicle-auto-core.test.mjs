import assert from "node:assert/strict";
import test from "node:test";
import { createAutoRunLock, getAutoRange, normalizeAutoState } from "../modules/chronicle/autoCore.js";

test("does not prepare a batch before enough new real message indexes exist", () => {
    assert.deepEqual(getAutoRange({ processedUntil: 443, batchSize: 30 }, 453), {
        processedUntil: 443,
        start: 444,
        end: 473,
        ready: false,
    });
});

test("prepares exactly the next full batch from processedUntil", () => {
    assert.deepEqual(getAutoRange({ processedUntil: 443, batchSize: 30 }, 474), {
        processedUntil: 443,
        start: 444,
        end: 473,
        ready: true,
    });
    assert.deepEqual(getAutoRange({ processedUntil: 473, batchSize: 30 }, 504), {
        processedUntil: 473,
        start: 474,
        end: 503,
        ready: true,
    });
});

test("normalizes a processed index after chat rollback", () => {
    assert.equal(normalizeAutoState({ enabled: true, processedUntil: 473 }, 400).processedUntil, 399);
});

test("run lock allows only one concurrent pipeline per chat", () => {
    const lock = createAutoRunLock();
    assert.equal(lock.tryStart("chat-a"), true);
    assert.equal(lock.tryStart("chat-a"), false);
    assert.equal(lock.tryStart("chat-b"), true);
    lock.finish("chat-a");
    assert.equal(lock.tryStart("chat-a"), true);
});

test("chat-local state inputs retain independent settings", () => {
    const chatA = normalizeAutoState({ enabled: true, batchSize: 30, presetIds: ["arc"], processedUntil: 473 }, 600);
    const chatB = normalizeAutoState({ enabled: false, batchSize: 10, presetIds: ["relation"], processedUntil: 12 }, 50);
    assert.equal(chatA.enabled, true);
    assert.equal(chatA.processedUntil, 473);
    assert.equal(chatB.enabled, false);
    assert.equal(chatB.batchSize, 10);
});

test("a manually changed processed index becomes the next batch start", () => {
    assert.deepEqual(getAutoRange({ processedUntil: 300, batchSize: 30 }, 331), {
        processedUntil: 300,
        start: 301,
        end: 330,
        ready: true,
    });
});
