import assert from "node:assert/strict";
import test from "node:test";
import { createPocPromptWriter } from "../modules/ai-lorebook-resolver/pocCore.js";
import { createPromptManagerInjection, PROMPT_MANAGER_ITEM_ID } from "../modules/ai-lorebook-resolver/promptManagerInjection.js";

function createPromptManager(order) {
    const prompts = new Map();
    return {
        activeCharacter: { id: 100001 },
        addPrompt(prompt, identifier) {
            prompts.set(identifier, { identifier, ...prompt });
        },
        getPromptById(identifier) {
            return prompts.get(identifier) || null;
        },
        getPromptOrderForCharacter() {
            return order;
        },
    };
}

test("places Inkwell after World Info at the start", () => {
    const order = [{ identifier: "worldInfoBefore", enabled: true }, { identifier: "main", enabled: true }];
    const injection = createPromptManagerInjection(() => createPromptManager(order));
    assert.equal(injection.setContent("lore"), true);
    assert.deepEqual(order.map(({ identifier }) => identifier), ["worldInfoBefore", PROMPT_MANAGER_ITEM_ID, "main"]);
});

test("places Inkwell after World Info in the middle", () => {
    const order = [{ identifier: "main" }, { identifier: "worldInfoBefore" }, { identifier: "scenario" }];
    const manager = createPromptManager(order);
    assert.equal(createPromptManagerInjection(() => manager).setContent("lore"), true);
    assert.deepEqual(order.map(({ identifier }) => identifier), ["main", "worldInfoBefore", PROMPT_MANAGER_ITEM_ID, "scenario"]);
});

test("places Inkwell after World Info near the end", () => {
    const order = [{ identifier: "main" }, { identifier: "chatHistory" }, { identifier: "worldInfoBefore" }, { identifier: "jailbreak" }];
    const manager = createPromptManager(order);
    assert.equal(createPromptManagerInjection(() => manager).setContent("lore"), true);
    assert.deepEqual(order.map(({ identifier }) => identifier), ["main", "chatHistory", "worldInfoBefore", PROMPT_MANAGER_ITEM_ID, "jailbreak"]);
});

test("repeated synchronization remains unique", () => {
    const order = [{ identifier: "main" }, { identifier: "worldInfoBefore" }, { identifier: "scenario" }, { identifier: PROMPT_MANAGER_ITEM_ID }, { identifier: "jailbreak" }];
    const manager = createPromptManager(order);
    const injection = createPromptManagerInjection(() => manager);
    assert.equal(injection.setContent("first"), true);
    assert.equal(injection.setContent("second"), true);
    assert.equal(order.filter(({ identifier }) => identifier === PROMPT_MANAGER_ITEM_ID).length, 1);
    assert.equal(manager.getPromptById(PROMPT_MANAGER_ITEM_ID).content, "second");
});

test("preserves the relative order of other prompts", () => {
    const order = [{ identifier: "main" }, { identifier: "worldInfoBefore" }, { identifier: "scenario" }, { identifier: "jailbreak" }];
    const manager = createPromptManager(order);
    createPromptManagerInjection(() => manager).setContent("lore");
    assert.deepEqual(order.map(({ identifier }) => identifier), ["main", "worldInfoBefore", PROMPT_MANAGER_ITEM_ID, "scenario", "jailbreak"]);
});

test("falls back safely when World Info is missing", () => {
    const manager = createPromptManager([{ identifier: "main" }, { identifier: "scenario" }]);
    const fallbackCalls = [];
    createPocPromptWriter((...args) => fallbackCalls.push(args), createPromptManagerInjection(() => manager))("lore");
    assert.deepEqual(fallbackCalls, [[PROMPT_MANAGER_ITEM_ID, "lore", 0, 0, false, 0]]);
    assert.equal(manager.getPromptById(PROMPT_MANAGER_ITEM_ID), null);
});

test("falls back safely when Prompt Manager is unavailable", () => {
    const fallbackCalls = [];
    createPocPromptWriter((...args) => fallbackCalls.push(args), createPromptManagerInjection(() => null))("lore");
    assert.deepEqual(fallbackCalls, [[PROMPT_MANAGER_ITEM_ID, "lore", 0, 0, false, 0]]);
});

test("falls back safely without an active Prompt Manager character", () => {
    const manager = createPromptManager([{ identifier: "worldInfoBefore" }]);
    manager.activeCharacter = null;
    const fallbackCalls = [];
    createPocPromptWriter((...args) => fallbackCalls.push(args), createPromptManagerInjection(() => manager))("lore");
    assert.deepEqual(fallbackCalls, [[PROMPT_MANAGER_ITEM_ID, "lore", 0, 0, false, 0]]);
});

test("follows the active preset after a switch", () => {
    const firstOrder = [{ identifier: "main" }, { identifier: "worldInfoBefore" }, { identifier: "scenario" }];
    const secondOrder = [{ identifier: "main" }, { identifier: "scenario" }, { identifier: "worldInfoBefore" }, { identifier: "jailbreak" }];
    let manager = createPromptManager(firstOrder);
    const injection = createPromptManagerInjection(() => manager);
    injection.setContent("first");
    manager = createPromptManager(secondOrder);
    injection.setContent("second");
    assert.deepEqual(secondOrder.map(({ identifier }) => identifier), ["main", "scenario", "worldInfoBefore", PROMPT_MANAGER_ITEM_ID, "jailbreak"]);
});
