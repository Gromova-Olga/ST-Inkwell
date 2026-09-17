import { getContext } from "../../core/stApi.js";
import { ConnectionProfileApi } from "../../core/connectionProfileApi.js";
import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { createPocRequestState, findCanonicalEntry, getAiManagedEntrySnapshot, isAiManagedEntry } from "./pocCore.js";
import { buildIndexerMessages, calculateTreeStatistics, createSourceFingerprint, getLoreTreeKey, hydrateNodeReferences, LORE_TREE_SCHEMA_VERSION, treeAfterBuildFailure, validateLoreTreeOutput } from "./treeCore.js";
import { getIndexerGenerationControls } from "./resolverCore.js";

let activeBuildController = null;
const buildState = createPocRequestState(() => {});

function getConfig() {
    return getSettings().aiLorebookResolver;
}

function abortBuild() {
    activeBuildController?.abort();
    activeBuildController = null;
}

async function loadEntries(lorebooks, context, request) {
    const entries = [];
    const allowed = new Set();
    for (const lorebook of lorebooks) {
        const data = await context.loadWorldInfo(lorebook);
        if (!buildState.isCurrent(request, context.chatId)) return null;
        for (const item of getAiManagedEntrySnapshot(lorebook, data)) {
            entries.push(item);
            allowed.add(`${lorebook}\u0000${String(item.entry.uid)}`);
        }
    }
    return { entries, allowed };
}

async function loadEntriesForStatus(lorebooks, context) {
    const entries = [];
    for (const lorebook of lorebooks) {
        const data = await context.loadWorldInfo(lorebook);
        entries.push(...getAiManagedEntrySnapshot(lorebook, data));
    }
    return entries;
}

export function getLoreTree(lorebooks) {
    return getConfig().loreTrees?.[getLoreTreeKey(lorebooks)] || null;
}

export async function getLoreTreeWithCurrentStatus(lorebooks, context = getContext()) {
    const tree = getLoreTree(lorebooks);
    if (!tree) return null;
    const fingerprint = createSourceFingerprint(await loadEntriesForStatus(lorebooks, context));
    if (tree.status === "ready" && tree.fingerprint?.value !== fingerprint.value) {
        tree.status = "stale";
        saveSettings();
    }
    return tree;
}

export async function buildLoreTree({ lorebooks, context = getContext() } = {}) {
    abortBuild();
    const config = getConfig();
    const books = [...new Set((lorebooks || []).filter(Boolean))];
    const key = getLoreTreeKey(books);
    const previous = config.loreTrees?.[key] || null;
    if (!config.indexerProfile) throw new Error("missing_indexer_profile");
    if (books.length === 0) throw new Error("no_managed_lorebooks");

    const request = buildState.begin(context.chatId);
    const controller = new AbortController();
    activeBuildController = controller;
    const timeout = setTimeout(() => controller.abort(), Math.max(1000, Number(config.indexerTimeoutMs || config.timeoutMs) || 15000));
    config.loreTrees[key] = { ...(previous || {}), status: "building", lorebooks: books, error: "" };
    saveSettings();
    try {
        const snapshot = await loadEntries(books, context, request);
        if (!snapshot) return null;
        const fingerprint = createSourceFingerprint(snapshot.entries);
        const text = await ConnectionProfileApi.request({
            profileName: config.indexerProfile,
            messages: buildIndexerMessages(snapshot.entries),
            temperature: getIndexerGenerationControls(config).temperature,
            maxTokens: getIndexerGenerationControls(config).maxTokens,
            signal: controller.signal,
        });
        if (!buildState.isCurrent(request, context.chatId)) return null;
        const nodes = hydrateNodeReferences(validateLoreTreeOutput(text, snapshot.allowed), snapshot.entries);
        const tree = {
            schemaVersion: LORE_TREE_SCHEMA_VERSION,
            status: "ready",
            lorebooks: books,
            fingerprint,
            indexedAt: Date.now(),
            indexerProfile: config.indexerProfile,
            nodes,
            error: "",
            lastBuildError: "",
        };
        Object.assign(tree, calculateTreeStatistics(tree));
        config.loreTrees[key] = tree;
        saveSettings();
        return tree;
    } catch (error) {
        if (!buildState.isCurrent(request, context.chatId)) return null;
        config.loreTrees[key] = treeAfterBuildFailure(previous, error);
        saveSettings();
        if (error?.name !== "AbortError") console.error("[ST-Inkwell] Lore Tree build failed", error);
        return null;
    } finally {
        clearTimeout(timeout);
        if (activeBuildController === controller) activeBuildController = null;
    }
}

export const rebuildLoreTree = buildLoreTree;

export function cancelLoreTreeBuild() {
    abortBuild();
    buildState.clear();
}

export async function updateLoreTree(options) {
    return rebuildLoreTree(options);
}

export async function resolveTreeReferences(references, context = getContext()) {
    const entries = [];
    for (const reference of references) {
        const data = await context.loadWorldInfo(reference.lorebook);
        const entry = findCanonicalEntry(data, reference.uid);
        if (entry?.content && isAiManagedEntry(entry)) entries.push({ lorebook: reference.lorebook, entry });
    }
    return entries;
}
