import { eventSource, event_types, getContext } from "../../core/stApi.js";
import { getSettings, isModuleEnabled, saveSettings } from "../../core/settingsStore.js";
import { ChronicleApiService } from "./apiService.js";
import { getPreset } from "./presets.js";
import { createEntryWithResolvedTitle } from "./lorebookWriter.js";
import { buildMultiPresetPrompt, getPresetSaveConfig, parseChronicleResults } from "./presetCore.js";
import { createAutoRunLock, getAutoRange, normalizeAutoState } from "./autoCore.js";

const runLock = createAutoRunLock();
let refreshUi = () => {};
let backgroundInitialized = false;
const activeRuns = new Set();

export function stopBackground() {
    for (const controller of activeRuns) controller.abort();
}

function getChatId(context = getContext()) {
    return context.getCurrentChatId?.() || context.chatId || "";
}

export function getAutoState(chatId = getChatId(), messageCount = (getContext().chat || []).length) {
    const chronicle = getSettings().chronicle;
    chronicle.autoByChat = chronicle.autoByChat || {};
    const previous = chronicle.autoByChat[chatId];
    const state = normalizeAutoState(previous, messageCount);
    chronicle.autoByChat[chatId] = state;
    if (previous && previous.processedUntil !== state.processedUntil) saveSettings();
    return state;
}

export function saveAutoState(chatId, state, messageCount = (getContext().chat || []).length) {
    getSettings().chronicle.autoByChat[chatId] = normalizeAutoState(state, messageCount);
    saveSettings();
    refreshUi();
}

function buildRangeMessages(messages, start, end) {
    const result = [];
    for (let index = start; index <= end; index++) {
        const message = messages[index];
        if (!message) continue;
        result.push({
            role: message.is_user ? "user" : "assistant",
            content: (message.mes || "")
                .replace(/<(comics|image|picture|figure|gallery)[^>]*>[\s\S]*?<\/\1>\n*/gi, "")
                .replace(/!\[[^\]]*\]\([^)]+\)\n*/g, "")
                .replace(/<img[^>]*>\n*/gi, "")
                .trim(),
        });
    }
    return result;
}

async function hideRange(context, start, end) {
    const execute = context.executeSlashCommandsWithOptions || context.executeSlashCommands;
    if (typeof execute !== "function") throw new Error("Штатная команда скрытия сообщений недоступна.");
    await execute.call(context, `/hide ${start}-${end}`);
}

export async function runAutoChronicle({ force = false } = {}) {
    if (!isModuleEnabled("chronicle")) return false;
    const context = getContext();
    const chatId = getChatId(context);
    const messages = context.chat || [];
    if (!chatId) return false;
    const state = getAutoState(chatId, messages.length);
    const range = getAutoRange(state, messages.length);

    if (!state.enabled || (!force && !range.ready) || !range.ready || !state.presetIds.length || !runLock.tryStart(chatId)) return false;
    const controller = new AbortController();
    activeRuns.add(controller);
    state.status = `Обрабатывается: ${range.start}-${range.end}`;
    saveAutoState(chatId, state, messages.length);

    try {
        const settings = getSettings().chronicle;
        if (!settings.lastProfile) throw new Error("Выберите профиль API в Настройках Chronicle.");
        const presets = state.presetIds.map(getPreset).filter(Boolean);
        if (presets.length !== state.presetIds.length) throw new Error("Один или несколько Auto Chronicles presets удалены.");
        const contextMessages = buildRangeMessages(messages, range.start, range.end);
        if (!contextMessages.length) throw new Error("Диапазон сообщений пуст.");

        const text = await ChronicleApiService.generate({
            profileName: settings.lastProfile,
            systemPrompt: buildMultiPresetPrompt(presets, settings.language),
            contextMessages,
            temperature: settings.temperature ?? 0.7,
            maxTokens: settings.maxTokens || 800,
            language: settings.language || "ru",
            signal: controller.signal,
        });
        if (controller.signal.aborted) return false;
        // Once a batch starts writing, finish it as a unit so re-enabling
        // Chronicle won't write the first entries again on the next run.
        activeRuns.delete(controller);
        const results = parseChronicleResults(text.replace(/\*/g, ""), state.presetIds);
        const resultByPreset = new Map(results.map((result) => [result.presetId, result]));

        if (getChatId() !== chatId) throw new Error("Активный чат изменился во время обработки.");

        // Validate every result and destination before writing the first entry.
        const writes = presets.map((preset) => {
            const result = resultByPreset.get(preset.id);
            if (!result?.content) throw new Error(`Нет результата для preset ${preset.name}.`);
            const save = getPresetSaveConfig(preset, settings);
            if (!save.lorebook) throw new Error(`Для preset ${preset.name} не выбран lorebook.`);
            const title = save.titleMode === "static" ? save.staticTitle : (result.title || `Запись ${range.start}-${range.end}`);
            if (!title) throw new Error(`Для preset ${preset.name} не задано название.`);
            return { result, save, title };
        });
        for (const { result, save, title } of writes) {
            await createEntryWithResolvedTitle(save.lorebook, title, result.content, {
                position: settings.position,
                status: save.status,
                keys: save.generateKeys ? result.keys : [],
                uniqueTitle: save.titleMode === "static",
                prefixType: save.prefixType || null,
            });
        }

        if (getChatId() !== chatId) throw new Error("Активный чат изменился во время обработки.");
        if (state.autoHide) await hideRange(context, range.start, range.end);
        state.processedUntil = range.end;
        state.status = "Готово";
        saveAutoState(chatId, state, messages.length);
        return true;
    } catch (error) {
        if (controller.signal.aborted) return false;
        state.status = `Ошибка: ${error.message}`;
        saveAutoState(chatId, state, messages.length);
        return false;
    } finally {
        activeRuns.delete(controller);
        if (controller.signal.aborted) {
            const current = getAutoState(chatId, messages.length);
            if (current.status === state.status) saveAutoState(chatId, { ...current, status: "" }, messages.length);
        }
        runLock.finish(chatId);
        refreshUi();
    }
}

export function setAutoUiRefresh(fn) {
    refreshUi = fn;
}

export function initBackground({ eventSource: source = eventSource, eventTypes = event_types } = {}) {
    if (backgroundInitialized) return;
    backgroundInitialized = true;
    const check = () => { runAutoChronicle(); };
    source.on(eventTypes.MESSAGE_SENT, check);
    source.on(eventTypes.MESSAGE_RECEIVED, check);
    source.on(eventTypes.CHAT_CHANGED, () => {
        if (!isModuleEnabled("chronicle")) return;
        const context = getContext();
        const chatId = getChatId(context);
        if (chatId) getAutoState(chatId, (context.chat || []).length);
        refreshUi();
    });
}
