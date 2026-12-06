import { getContext, eventSource, event_types, promptManager } from "../../core/stApi.js";
import { ConnectionProfileApi } from "../../core/connectionProfileApi.js";
import { getSettings, isModuleEnabled } from "../../core/settingsStore.js";
import { createPocPromptWriter, createPocRequestState, findCanonicalEntry, getAiManagedEntrySnapshot, isAiManagedEntry, suppressManagedEntries } from "./pocCore.js";
import { appendPendingUserMessage, buildRecentMessages, buildResolverMessages, formatResolvedLore, getCustomResolverInstructions, getEffectiveResolverConfig, getResolverGenerationControls, parseResolverSelection } from "./resolverCore.js";
import { buildLoreTreeResolverMessages } from "./treeCore.js";
import { cancelLoreTreeBuild, getLoreTreeWithCurrentStatus } from "./treeService.js";
import { createResolverLifecycle } from "./lifecycle.js";
import { createLastResolverResult, lastResolverResultStore } from "./lastResultCore.js";
import { createPromptManagerInjection } from "./promptManagerInjection.js";

export const POC_PROMPT_KEY = "st-inkwell-ai-lorebook";
const CHAT_METADATA_KEY = "aiLorebookResolver";

const lifecycle = createResolverLifecycle();
const promptManagerInjection = createPromptManagerInjection(() => promptManager);
const requestState = createPocRequestState((content, context, placement) => setPrompt(content, context, placement));
let initialized = false;

function getGlobalConfig() {
    return getSettings().aiLorebookResolver;
}

function getChatConfig(context) {
    return context.chatMetadata?.[CHAT_METADATA_KEY] || null;
}

export function getResolverConfig(context = getContext()) {
    return getEffectiveResolverConfig(getGlobalConfig(), getChatConfig(context));
}

export function getManagedLorebooks(context = getContext()) {
    if (!isModuleEnabled("ai-lorebook-resolver")) return new Set();
    const config = getResolverConfig(context);
    if (!config.enabled || !Array.isArray(config.managedLorebooks)) return new Set();
    return new Set(config.managedLorebooks.filter((name) => typeof name === "string" && name));
}

export function onWorldInfoEntriesLoaded(sourceArrays) {
    const managedLorebooks = getManagedLorebooks();
    if (managedLorebooks.size === 0) return;
    const removed = suppressManagedEntries(sourceArrays, managedLorebooks);
    if (removed > 0) console.debug(`[ST-Inkwell] Suppressed ${removed} AI-managed World Info entries`);
}

export async function getCanonicalEntry(lorebookName, uid, context = getContext()) {
    if (!lorebookName || uid === undefined || uid === null) return null;
    const worldInfo = await context.loadWorldInfo(lorebookName);
    return findCanonicalEntry(worldInfo, uid);
}

function setPrompt(content, context = getContext(), placement = {}) {
    createPocPromptWriter(context.setExtensionPrompt, promptManagerInjection)(content, placement);
}

function abortActiveRequest() {
    lifecycle.cancelActive();
}

export function clearResolverInjection(context = getContext(), { abort = true } = {}) {
    if (abort) abortActiveRequest();
    requestState.clear(context);
}

export function installGenerationInterceptor() {
    // Раньше резолвер запускался в обработчике GENERATION_STARTED — но это
    // событие не гарантированно дожидается таверной, прежде чем она соберёт
    // и отправит промпт. На обычном сообщении обычно есть запас по времени
    // (пока печатаешь/жмёшь ввод), на свайпе — почти нет, и лор просто не
    // успевал попасть в setExtensionPrompt до отправки.
    //
    // generate_interceptor, в отличие от GENERATION_STARTED, таверна
    // ГАРАНТИРОВАННО await'ит перед тем как реально отправить запрос —
    // это и есть штатный механизм ST для правки промпта перед отправкой.
    // Поэтому резолвер теперь целиком живёт здесь.
    globalThis.STInkwell_generateInterceptor = async function (_chat, _contextSize, abort, type) {
        if (type === "quiet" || !isModuleEnabled("ai-lorebook-resolver")) return;

        lifecycle.beginAttempt();
        await injectResolverEntries();

        // Stop мог прийти, пока мы ждали резолвер (см. GENERATION_STOPPED ниже) —
        // тогда саму генерацию, которая всё это время ждала нас, нужно погасить.
        if (lifecycle.consumeStopRequest()) {
            console.debug("[ST-Inkwell] Generation interceptor: aborting generation after resolver stop");
            abort(true);
        }
    };
}

async function collectSnapshotEntries(managedLorebooks, context, request) {
    const entries = [];
    const allowed = new Set();
    for (const lorebook of managedLorebooks) {
        const worldInfo = await context.loadWorldInfo(lorebook);
        if (!requestState.isCurrent(request, context.chatId)) return null;
        for (const item of getAiManagedEntrySnapshot(lorebook, worldInfo)) {
            entries.push(item);
            allowed.add(`${lorebook}\u0000${String(item.entry.uid)}`);
        }
    }
    return { entries, allowed };
}

async function resolveFreshEntries(references, context, request) {
    const entries = [];
    for (const reference of references) {
        const entry = await getCanonicalEntry(reference.lorebook, reference.uid, context);
        if (!requestState.isCurrent(request, context.chatId)) return null;
        if (entry?.content && isAiManagedEntry(entry)) entries.push({ lorebook: reference.lorebook, entry });
    }
    return entries;
}

function timeoutSignal(timeoutMs, controller) {
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, Math.max(1000, Number(timeoutMs) || 15000));
    return {
        clear: () => clearTimeout(timer),
        timedOut: () => timedOut,
    };
}

function getPendingUserMessage() {
    try {
        return $("#send_textarea").val();
    } catch {
        return "";
    }
}

export async function injectResolverEntries(context = getContext()) {
    if (!isModuleEnabled("ai-lorebook-resolver")) return;
    abortActiveRequest();
    const request = requestState.begin(context.chatId, context);
    const config = getResolverConfig(context);
    const managedLorebooks = getManagedLorebooks(context);
    const storyEngine = config.storyEngine || {};
    const customInstructions = getCustomResolverInstructions(config);
    const storyEngineLastFiredAt = Number(getChatConfig(context)?.storyEngineLastFiredAt);
    const storyEngineEnabled = storyEngine.enabled === true
        && (!Number.isFinite(storyEngineLastFiredAt) || context.chat.length - storyEngineLastFiredAt >= Number(storyEngine.gapMessages));

    if (!config.enabled || managedLorebooks.size === 0 || !context.chatId) return;
    if (!config.resolverProfile) {
        console.warn("[ST-Inkwell] AI Lorebook Resolver is enabled but no Connection Profile is selected");
        return;
    }

    const controller = new AbortController();
    const lifecycleVersion = lifecycle.begin(controller);
    const timeout = timeoutSignal(config.timeoutMs, controller);
    try {
        const recentMessages = appendPendingUserMessage(
            buildRecentMessages(context.chat, config.contextMessages),
            getPendingUserMessage(),
        );
        let messages;
        let allowed;
        let tree = null;
        if (config.mode === "loreTree") {
            tree = await getLoreTreeWithCurrentStatus([...managedLorebooks], context);
            if (!requestState.isCurrent(request, context.chatId)) return;
            if (tree?.status !== "ready") {
                console.warn("[ST-Inkwell] Lore Tree is not ready; continuing without AI lore");
                return;
            }
            allowed = new Set();
            for (const node of tree.nodes || []) {
                const collect = (current) => {
                    for (const reference of current.references || []) allowed.add(`${reference.lorebook}\u0000${String(reference.uid)}`);
                    for (const child of current.children || []) collect(child);
                };
                collect(node);
            }
            messages = buildLoreTreeResolverMessages(
                recentMessages,
                tree,
                storyEngineEnabled,
                customInstructions,
            );
        } else {
            const snapshot = await collectSnapshotEntries(managedLorebooks, context, request);
            if (!snapshot || snapshot.entries.length === 0) return;
            allowed = snapshot.allowed;
            messages = buildResolverMessages(
                recentMessages,
                snapshot.entries,
                storyEngineEnabled,
                customInstructions,
            );
        }
        const text = await ConnectionProfileApi.request({
            profileName: config.resolverProfile,
            messages,
            temperature: getResolverGenerationControls(config).temperature,
            maxTokens: getResolverGenerationControls(config).maxTokens,
            signal: controller.signal,
            source: "resolver",
        });
        if (!requestState.isCurrent(request, context.chatId)) return;

        const selection = parseResolverSelection(text, allowed, config.maxSelectedEntries, {
            maxPlotPushEntries: storyEngineEnabled ? storyEngine.maxPlotPushEntries : 0,
        });
        if (selection.selected.length === 0 && selection.plotPush.length === 0) return;
        const freshEntries = await resolveFreshEntries(selection.selected, context, request);
        const freshPlotPushEntries = await resolveFreshEntries(selection.plotPush, context, request);
        if (!freshEntries || !freshPlotPushEntries || (freshEntries.length === 0 && freshPlotPushEntries.length === 0) || !requestState.isCurrent(request, context.chatId)) return;
        if (requestState.apply(request, context.chatId, formatResolvedLore(freshEntries, freshPlotPushEntries), context, config.placement)) {
            lastResolverResultStore.save(
                context.chatId,
                createLastResolverResult(config.mode, freshEntries, freshPlotPushEntries, tree),
            );
            if (freshPlotPushEntries.length > 0) {
                context.chatMetadata[CHAT_METADATA_KEY] = {
                    ...getChatConfig(context),
                    storyEngineLastFiredAt: context.chat.length,
                };
                context.saveMetadataDebounced?.();
            }
        }
    } catch (error) {
        if (error?.name === "AbortError") {
            if (timeout.timedOut()) {
                console.warn("[ST-Inkwell] AI Lorebook Resolver timed out; continuing without AI lore");
            } else {
                console.debug("[ST-Inkwell] AI Lorebook Resolver request cancelled");
            }
        } else if (requestState.isCurrent(request, context.chatId)) {
            console.error("[ST-Inkwell] AI Lorebook Resolver failed; continuing without AI lore", error);
        }
    } finally {
        timeout.clear();
        lifecycle.finish(controller, lifecycleVersion);
        if (requestState.isCurrent(request, context.chatId) && controller.signal.aborted) {
            requestState.apply(request, context.chatId, "", context, config.placement);
        }
    }
}

export function getChatResolverOverride(context = getContext()) {
    return { ...getChatConfig(context) };
}

export function getLastResolverResult(chatId = getContext().chatId) {
    return lastResolverResultStore.get(chatId);
}

export function saveChatResolverOverride(override, context = getContext()) {
    if (!context.chatMetadata) throw new Error("Open a chat before saving chat-specific Resolver settings");
    context.chatMetadata[CHAT_METADATA_KEY] = {
        ...getChatConfig(context),
        enabled: Boolean(override.enabled),
        managedLorebooks: Array.isArray(override.managedLorebooks) ? override.managedLorebooks : [],
    };
    context.saveMetadataDebounced?.();
}

export function initBackground() {
    if (initialized) return;
    initialized = true;
    installGenerationInterceptor();
    eventSource.on(event_types.WORLDINFO_ENTRIES_LOADED, onWorldInfoEntriesLoaded);
    eventSource.on(event_types.GENERATION_ENDED, () => {
        if (!isModuleEnabled("ai-lorebook-resolver")) return;
        lifecycle.resetStopRequest();
        clearResolverInjection(getContext(), { abort: false });
    });
    eventSource.on(event_types.GENERATION_STOPPED, () => {
        if (!isModuleEnabled("ai-lorebook-resolver")) return;
        lifecycle.cancelActive({ userStop: true });
        clearResolverInjection();
    });
    eventSource.on(event_types.CHAT_CHANGED, () => {
        if (!isModuleEnabled("ai-lorebook-resolver")) return;
        lifecycle.resetStopRequest();
        clearResolverInjection();
        cancelLoreTreeBuild();
    });
}

export function stopBackground() {
    lifecycle.resetStopRequest();
    clearResolverInjection();
    cancelLoreTreeBuild();
}
