import { getContext, getPastCharacterChats, isGenerating } from "../../core/stApi.js";
import { escapeHtml } from "../../shared/utils.js";
import { cleanChatSwipes, scanMessagesForSwipes } from "./swipeCore.mjs";
import { mountFiles } from "./files.js";
import { t } from "../../core/i18n.js";

const state = { scan: [], chatFileName: null, manualRemovals: new Map(), running: false };

function normalizeFileName(fileName) {
    return String(fileName || "").replace(/\.jsonl$/i, "");
}

function currentChatFileName(context) {
    return context?.getCurrentChatId?.() ?? context?.chatId ?? null;
}

function warnInvalidSwipe(message) {
    console.warn(message);
}

async function request(path, body) {
    const context = getContext();
    const response = await fetch(path, {
        method: "POST",
        headers: context?.getRequestHeaders?.() || { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return response.json();
}

async function readChat(chatFileName, characterId = getContext()?.characterId, isGroup = Boolean(getContext()?.groupId)) {
    const context = getContext();
    if (isGroup) return request("/api/chats/group/get", { id: normalizeFileName(chatFileName) });
    const character = context?.characters?.[characterId];
    if (!character) throw new Error("Персонаж для текущего чата не найден.");
    return request("/api/chats/get", { avatar_url: character.avatar, file_name: normalizeFileName(chatFileName) });
}

async function saveChat(chatFileName, messages) {
    const context = getContext();
    if (context?.groupId) return request("/api/chats/group/save", { id: normalizeFileName(chatFileName), chat: messages });
    const character = context?.characters?.[context?.characterId];
    if (!character) throw new Error("Персонаж для текущего чата не найден.");
    return request("/api/chats/save", { avatar_url: character.avatar, file_name: normalizeFileName(chatFileName), chat: messages });
}

/** Scans an arbitrary current-character chat without changing it. */
export async function scanChatForSwipes(chatFileName) {
    const context = getContext();
    const current = currentChatFileName(context);
    const messages = String(normalizeFileName(chatFileName)) === String(normalizeFileName(current)) ? context.chat : await readChat(chatFileName);
    return scanMessagesForSwipes(messages, warnInvalidSwipe);
}

/** Returns per-chat results plus a compact aggregate for all chats of a character. */
export async function scanAllChatsForCharacter(characterId = getContext()?.characterId) {
    const chats = await getPastCharacterChats(characterId) || [];
    const results = [];
    for (const chat of chats) {
        const chatFileName = chat.file_id ?? chat.file_name ?? chat.name ?? chat.id;
        if (!chatFileName) continue;
        const messages = await readChat(chatFileName, characterId, false);
        const scan = scanMessagesForSwipes(messages, warnInvalidSwipe);
        if (scan.length) results.push({ chatFileName, messages: scan });
    }
    return {
        chats: results,
        chatCount: results.length,
        messageCount: results.reduce((total, chat) => total + chat.messages.length, 0),
        removableSwipes: results.reduce((total, chat) => total + chat.messages.reduce((count, message) => count + message.totalSwipes - 1, 0), 0),
    };
}

function render(container) {
    const $container = $(container);
    const rows = state.scan.map((message) => `<article class="cl-message"><strong>Сообщение #${message.messageIndex + 1}</strong><span>${message.totalSwipes} вариантов, активен #${message.activeSwipeId + 1}</span>${message.swipePreviews.map((swipe) => `<label class="cl-swipe ${swipe.isActive ? "cl-swipe--active" : ""}"><input type="checkbox" data-message="${message.messageIndex}" data-swipe="${swipe.index}" ${swipe.isActive ? "disabled checked" : state.manualRemovals.get(message.messageIndex)?.has(swipe.index) ? "checked" : ""} /> <b>#${swipe.index + 1}${swipe.isActive ? " активный" : ""}</b> ${escapeHtml(swipe.textPreview || "(пустой вариант)")}</label>`).join("")}</article>`).join("");
    $container.find("#cl-results").html(rows || "<p class=\"cl-empty\">В текущем чате сообщений с несколькими свайпами нет.</p>");
    const removable = state.scan.reduce((sum, message) => sum + message.totalSwipes - 1, 0);
    $container.find("#cl-status").text(state.scan.length ? `Сообщений: ${state.scan.length}; можно удалить до ${removable} вариантов.` : "");
    $container.find("#cl-apply").prop("disabled", !state.scan.length || state.running);
}

async function scanCurrent(container) {
    const context = getContext();
    const chatFileName = currentChatFileName(context);
    if (!chatFileName) { toastr.warning("Сначала откройте чат.", t("tab.cleaning")); return; }
    state.chatFileName = chatFileName;
    state.manualRemovals.clear();
    $(container).find("#cl-status").text("Сканирование чата...");
    try { state.scan = await scanChatForSwipes(chatFileName); render(container); }
    catch (error) { $(container).find("#cl-status").text(`Не удалось прочитать чат: ${error.message}`); }
}

async function applyCleanup(container) {
    const context = getContext();
    if (isGenerating()) { toastr.warning("Свайпы нельзя удалить, пока идёт генерация ответа.", t("tab.cleaning")); return; }
    const mode = $(container).find("input[name=cl-mode]:checked").val();
    const lastN = Number($(container).find("#cl-last-n").val());
    const message = mode === "manual" ? "Удалить отмеченные неактивные варианты?" : "Перед очисткой штатный механизм SillyTavern создаст резервную копию чата. Продолжить?";
    if (!confirm(message)) return;

    state.running = true;
    render(container);
    try {
        const original = context.chat;
        const result = cleanChatSwipes(original, { mode, lastN, manualRemovals: state.manualRemovals }, warnInvalidSwipe);
        if (!result.swipesRemoved) { toastr.info("По выбранному правилу удалять нечего.", t("tab.cleaning")); return; }
        // A normal ST save snapshots the unmodified in-memory chat before the API write below.
        await context.saveChat?.();
        await saveChat(state.chatFileName, result.messages);
        await context.reloadCurrentChat?.();
        toastr.success(`Затронуто сообщений: ${result.messagesAffected}; удалено вариантов: ${result.swipesRemoved}; освобождено примерно ${result.freedCharacters.toLocaleString()} символов. Резервная копия создана SillyTavern.`, t("tab.cleaning"));
        await scanCurrent(container);
    } catch (error) {
        console.error("[ST-Inkwell Cleaning]", error);
        toastr.error(`Не удалось удалить свайпы: ${error.message}`, t("tab.cleaning"));
    } finally { state.running = false; render(container); }
}

export function mount(container) {
    $(container).html(`<div class="cl-tabs"><button class="menu_button active" data-cl-tab="swipes">Свайпы</button><button class="menu_button" data-cl-tab="backups">Бэкапы</button></div><div id="cl-swipes-panel" class="cl-panel"><p>Удаляет только неактивные текстовые свайпы. Файлы изображений не затрагиваются. Перед сохранением SillyTavern создаёт штатный бэкап чата.</p><div class="cl-toolbar"><button id="cl-scan" class="menu_button">Сканировать текущий чат</button><span id="cl-status"></span></div><fieldset class="cl-modes"><legend>Режим очистки</legend><label><input type="radio" name="cl-mode" value="active" checked /> Оставить только активный</label><label><input type="radio" name="cl-mode" value="last" /> Оставить последние <input id="cl-last-n" type="number" min="1" value="2" /> (активный сохранится всегда)</label><label><input type="radio" name="cl-mode" value="manual" /> Ручной выбор вариантов для удаления</label></fieldset><div id="cl-results"></div><button id="cl-apply" class="menu_button" disabled>Применить очистку</button></div><div id="cl-backups-panel" hidden></div>`);
    const $container = $(container);
    $container.on("click", "#cl-scan", () => scanCurrent(container));
    $container.on("change", ".cl-swipe input", function () {
        const messageIndex = Number($(this).data("message"));
        const swipeIndex = Number($(this).data("swipe"));
        const selected = state.manualRemovals.get(messageIndex) || new Set();
        this.checked ? selected.add(swipeIndex) : selected.delete(swipeIndex);
        state.manualRemovals.set(messageIndex, selected);
    });
    $container.on("click", "#cl-apply", () => applyCleanup(container));
    $container.on("click", "[data-cl-tab]", function () { const tab = $(this).data("cl-tab"); $container.find("[data-cl-tab]").toggleClass("active", $(this).data("cl-tab") === tab); $container.find("#cl-swipes-panel").prop("hidden", tab !== "swipes"); $container.find("#cl-backups-panel").prop("hidden", tab !== "backups"); if (tab === "backups" && !$container.find("#cl-backups-panel").children().length) mountFiles($container.find("#cl-backups-panel")[0]); });
}

export function onShow(container) {
    if (state.chatFileName !== currentChatFileName(getContext())) scanCurrent(container);
}
