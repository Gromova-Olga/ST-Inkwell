import { chat, eventSource, event_types, getContext, SlashCommandParser } from "../../core/stApi.js";
import { getSettings, isModuleEnabled, saveSettings } from "../../core/settingsStore.js";
import { openWindowToTab } from "../../core/windowManager.js";
import { escapeHtml } from "../../shared/utils.js";
import { calculateContextStats, groupWorldInfoEntries, parseMessageRange, proxyButtonContent } from "./omniBlockCore.mjs";

const strategy = { constant: "🔵", normal: "🟢", vectorized: "🔗" };
const mountedContainers = new Set();
let initialized = false;
let backgroundEventsBound = false;
let lastPromptData = null;
let currentEntryList = [];
let selectedMessageId = null;
let compactPopover = null;

function config() {
    return getSettings().omniBlock;
}

function getStrategy(entry) {
    if (entry.constant === true) return "constant";
    if (entry.vectorized === true) return "vectorized";
    return "normal";
}

function tokenCount(text) {
    const context = getContext();
    return typeof context?.getTokenCount === "function" ? context.getTokenCount(text || "") : 0;
}

function contextStats() {
    return calculateContextStats(chat, lastPromptData?.prompt, tokenCount);
}

function renderWorldInfo() {
    if (!currentEntryList.length) return '<p class="ob-empty">Нет активированных записей World Info.</p>';
    const groups = groupWorldInfoEntries(currentEntryList);
    return Object.entries(groups).map(([world, entries]) => `<section class="ob-world"><h3>${escapeHtml(world)}</h3>${entries.map((entry) => {
        const title = entry.comment?.length ? entry.comment : (entry.key || []).join(", ");
        const tooltip = `[${entry.world}] ${title}\n---\n${entry.content || ""}`;
        return `<div class="ob-entry" title="${escapeHtml(tooltip)}"><span>${strategy[getStrategy(entry)]}</span><span class="ob-entry-title">${escapeHtml(title || "Без названия")}</span><small>${tokenCount(entry.content)}t</small></div>`;
    }).join("")}</section>`).join("");
}

function rangeActionLabel(value) {
    const parsed = parseMessageRange(value);
    return parsed && chat?.[parsed.start]?.is_system ? "Показать сообщения" : "Скрыть сообщения";
}

function nativeActions() {
    return $(`.mes[mesid="${selectedMessageId}"]`).find(".mes_button").not(".ob-trigger-btn, .mes_edit_btn, .mes_edit_buttons_close, .mes_reasoning_actions .mes_button");
}

function nativeActionButtonsHtml() {
    return nativeActions().map((index, element) => {
        const $element = $(element);
        return `<button class="ob-proxy-action" type="button" data-native-index="${index}" title="${escapeHtml($element.attr("title") || "Действие сообщения")}">${proxyButtonContent($element.html(), $element.attr("class"))}</button>`;
    }).get().join("");
}

function proxyActionsHtml() {
    if (!Number.isInteger(selectedMessageId) || !chat?.[selectedMessageId]) return '<p class="ob-empty">Выберите сообщение кнопкой дракона, чтобы открыть быстрые действия.</p>';
    const hidden = chat[selectedMessageId].is_system;
    const defaultRange = `${selectedMessageId}-${selectedMessageId + 5}`;
    return `<div class="ob-actions"><button class="ob-proxy-action" id="ob-toggle-message" type="button" title="Показать или скрыть сообщение"><i class="fa-solid ${hidden ? "fa-eye" : "fa-eye-slash"}"></i></button>${nativeActionButtonsHtml()}</div><form id="ob-range-form" class="ob-range-form"><label for="ob-range">Диапазон сообщений</label><input id="ob-range" type="text" inputmode="numeric" value="${defaultRange}" aria-describedby="ob-range-help"><button id="ob-range-submit" class="menu_button" type="submit">${rangeActionLabel(defaultRange)}</button><span id="ob-range-help">Скрыть или показать сообщения по номеру либо диапазону X-Y.</span></form>`;
}

function render(container) {
    const stats = contextStats();
    const promptAvailable = Boolean(lastPromptData);
    $(container).html(`<div class="ob-panel"><header><h2>ST Omni Block</h2><p>Статистика контекста, активные записи World Info и быстрые действия над выбранным сообщением.</p><div class="ob-toolbar"><button id="ob-count" class="menu_button" type="button"><i class="fa-solid fa-magnifying-glass"></i> Подсчитать контекст</button><label><input id="ob-hide-native" type="checkbox" ${config().hideNativeMessageActions ? "checked" : ""}> Скрыть стандартные действия сообщений</label></div><fieldset class="ob-trigger-mode"><legend>Кнопка Omni Block над сообщением</legend><label><input type="radio" name="ob-trigger-mode" value="compact" ${config().triggerMode !== "main" ? "checked" : ""}> Компактное окно у сообщения</label><label><input type="radio" name="ob-trigger-mode" value="main" ${config().triggerMode === "main" ? "checked" : ""}> Открывать основную вкладку</label></fieldset></header><section class="ob-section"><h3>Быстрые действия</h3><div id="ob-actions">${proxyActionsHtml()}</div></section><section class="ob-section"><h3>Сообщения</h3><p class="ob-tech-note">Скрытые сообщения помечены Tavern как системные (<code>is_system</code>) и не попадают в обычный контекст.</p><dl class="ob-stats"><div><dt>Всего</dt><dd>${stats.totalMessages}</dd></div><div><dt>Видимые</dt><dd>${stats.visibleMessages}</dd></div><div><dt>Скрытые (/hide)</dt><dd>${stats.hiddenMessages}</dd></div><div><dt>Токены видимых</dt><dd>${stats.visibleTokens.toLocaleString()}</dd></div><div><dt>Токены скрытых</dt><dd>${stats.hiddenTokens.toLocaleString()}</dd></div></dl></section><section class="ob-section"><h3>Последний отправленный prompt</h3>${promptAvailable ? `<dl class="ob-stats"><div><dt>Всего токенов</dt><dd>${stats.totalPromptTokens.toLocaleString()}</dd></div><div><dt>System</dt><dd>${stats.systemTokens.toLocaleString()}</dd></div><div><dt>Остальное</dt><dd>${(stats.totalPromptTokens - stats.systemTokens).toLocaleString()}</dd></div></dl>` : '<p class="ob-empty">Сначала выполните генерацию.</p>'}</section><section class="ob-section"><h3>Активированные World Info</h3><div class="ob-world-list">${renderWorldInfo()}</div></section></div>`);
}

function refreshMounted() {
    for (const container of mountedContainers) render(container);
}

async function toggleMessages(range, forceState = null) {
    const firstId = Number.parseInt(range.split("-")[0], 10);
    const targetState = forceState ?? !chat?.[firstId]?.is_system;
    const commandName = targetState ? "hide" : "unhide";
    const command = SlashCommandParser.commands[commandName];
    if (command) await command.callback({}, range);
}

function injectButtonsToMessages() {
    $(".mes_buttons").each(function () {
        if (!$(this).find(".ob-trigger-btn").length) $(this).prepend('<div class="mes_button interactable fa-solid fa-dragon ob-trigger-btn" title="Инспектор контекста" tabindex="0" role="button"></div>');
    });
}

function applyNativeActionsVisibility() {
    $("body").toggleClass("ob-hide-native-actions", Boolean(config().hideNativeMessageActions));
}

function updateWorldInfo(entryList) {
    currentEntryList = [...entryList];
    refreshMounted();
}

function closeCompactPopover() {
    compactPopover?.remove();
    compactPopover = null;
}

function positionCompactPopover(trigger) {
    const rect = trigger.getBoundingClientRect();
    const width = compactPopover.outerWidth();
    const height = compactPopover.outerHeight();
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const below = rect.bottom + 8;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, rect.top - height - 8);
    compactPopover.css({ left, top });
}

function renderCompactPopover(trigger) {
    closeCompactPopover();
    const hidden = chat?.[selectedMessageId]?.is_system;
    const stats = contextStats();
    const promptAvailable = Boolean(lastPromptData);
    const defaultRange = `${selectedMessageId}-${selectedMessageId + 5}`;
    compactPopover = $(`<section id="ob-compact-popover" class="ob-compact-popover" aria-label="Инспектор контекста"><header><strong>Инспектор контекста</strong><button id="ob-compact-close" type="button" title="Закрыть" aria-label="Закрыть"><i class="fa-solid fa-xmark"></i></button></header><div class="ob-compact-actions"><button class="ob-proxy-action" id="ob-compact-toggle-message" type="button" title="Показать или скрыть сообщение"><i class="fa-solid ${hidden ? "fa-eye" : "fa-eye-slash"}"></i></button>${nativeActionButtonsHtml()}</div><form id="ob-compact-range-form" class="ob-compact-range"><input id="ob-compact-range" type="text" inputmode="numeric" value="${defaultRange}" aria-label="Диапазон сообщений"><button id="ob-compact-range-submit" type="submit">${rangeActionLabel(defaultRange)}</button></form><section class="ob-compact-section"><button id="ob-compact-count" class="menu_button" type="button"><i class="fa-solid fa-magnifying-glass"></i> Подсчитать контекст</button><h3>Сообщения</h3><dl class="ob-compact-stats"><div><dt>Всего</dt><dd>${stats.totalMessages}</dd></div><div><dt>Видимые</dt><dd>${stats.visibleMessages}</dd></div><div><dt>Скрытые</dt><dd>${stats.hiddenMessages}</dd></div><div><dt>Токены</dt><dd>${stats.visibleTokens.toLocaleString()} / ${stats.hiddenTokens.toLocaleString()}</dd></div></dl><h3>Последний prompt</h3>${promptAvailable ? `<p class="ob-compact-prompt">Всего: <strong>${stats.totalPromptTokens.toLocaleString()}t</strong></p>` : '<p class="ob-empty">Сначала выполните генерацию.</p>'}</section><section class="ob-compact-section ob-compact-world-info"><h3>Активированные World Info</h3>${renderWorldInfo()}</section><label class="ob-compact-native-toggle"><input id="ob-compact-hide-native" type="checkbox" ${config().hideNativeMessageActions ? "checked" : ""}> Скрыть стандартные действия</label><button id="ob-compact-open-main" class="menu_button" type="button"><i class="fa-solid fa-up-right-from-square"></i> Открыть инспектор</button></section>`);
    $("body").append(compactPopover);
    positionCompactPopover(trigger);
}

function triggerNativeAction(index) {
    nativeActions().eq(Number(index)).trigger("click");
}

function bindEvents(container) {
    const $container = $(container);
    $container.off(".omni-block");
    $container.on("click.omni-block", "#ob-count", () => {
        refreshMounted();
        toastr.success("Контекст подсчитан.", "Инспектор контекста");
    });
    $container.on("change.omni-block", "#ob-hide-native", function () {
        config().hideNativeMessageActions = this.checked;
        saveSettings();
        applyNativeActionsVisibility();
    });
    $container.on("change.omni-block", "input[name='ob-trigger-mode']", function () {
        config().triggerMode = this.value;
        saveSettings();
    });
    $container.on("click.omni-block", "#ob-toggle-message", async () => {
        await toggleMessages(String(selectedMessageId));
        refreshMounted();
    });
    $container.on("input.omni-block", "#ob-range", function () {
        $container.find("#ob-range-submit").text(rangeActionLabel(this.value));
    });
    $container.on("submit.omni-block", "#ob-range-form", async (event) => {
        event.preventDefault();
        const parsed = parseMessageRange($container.find("#ob-range").val());
        if (!parsed) return toastr.error("Неверный формат. Используйте X-Y или X; начало диапазона не может быть больше конца.", "Инспектор контекста");
        const hidden = chat?.[parsed.start]?.is_system;
        await toggleMessages(parsed.range, !hidden);
        refreshMounted();
    });
    $container.on("click.omni-block", ".ob-proxy-action[data-native-index]", function () {
        triggerNativeAction($(this).data("native-index"));
    });
}

export function initBackground() {
    if (initialized) return;
    initialized = true;
    applyNativeActionsVisibility();
    injectButtonsToMessages();
    bindBackgroundEvents();
    $(document).on("click.omni-block", ".ob-trigger-btn", function (event) {
        event.preventDefault();
        event.stopPropagation();
        selectedMessageId = Number.parseInt($(this).closest(".mes").attr("mesid"), 10);
        if (config().triggerMode === "main") {
            closeCompactPopover();
            openWindowToTab("omni-block");
        } else {
            renderCompactPopover(this);
        }
    });
    $(document).on("click.omni-block", "#ob-compact-close", closeCompactPopover);
    $(document).on("click.omni-block", "#ob-compact-toggle-message", async () => {
        await toggleMessages(String(selectedMessageId));
        closeCompactPopover();
        refreshMounted();
    });
    $(document).on("click.omni-block", "#ob-compact-count", () => {
        const trigger = $(".mes[mesid='" + selectedMessageId + "'] .ob-trigger-btn")[0];
        if (trigger) renderCompactPopover(trigger);
    });
    $(document).on("change.omni-block", "#ob-compact-hide-native", function () {
        config().hideNativeMessageActions = this.checked;
        saveSettings();
        applyNativeActionsVisibility();
    });
    $(document).on("input.omni-block", "#ob-compact-range", function () {
        compactPopover?.find("#ob-compact-range-submit").text(rangeActionLabel(this.value));
    });
    $(document).on("submit.omni-block", "#ob-compact-range-form", async (event) => {
        event.preventDefault();
        const parsed = parseMessageRange(compactPopover?.find("#ob-compact-range").val());
        if (!parsed) return toastr.error("Неверный формат. Используйте X-Y или X; начало диапазона не может быть больше конца.", "Инспектор контекста");
        await toggleMessages(parsed.range, !chat?.[parsed.start]?.is_system);
        closeCompactPopover();
        refreshMounted();
    });
    $(document).on("click.omni-block", "#ob-compact-open-main", () => {
        closeCompactPopover();
        openWindowToTab("omni-block");
    });
    $(document).on("click.omni-block", "#ob-compact-popover .ob-proxy-action[data-native-index]", function () {
        triggerNativeAction($(this).data("native-index"));
        closeCompactPopover();
    });
    $(document).on("click.omni-block", (event) => {
        if (compactPopover && !$(event.target).closest("#ob-compact-popover, .ob-trigger-btn").length) closeCompactPopover();
    });
    $(window).on("resize.omni-block scroll.omni-block", closeCompactPopover);
}

function bindBackgroundEvents() {
    if (backgroundEventsBound) return;
    backgroundEventsBound = true;
    const listen = (type, handler) => eventSource.on(type, (...args) => {
        if (isModuleEnabled("omni-block")) return handler(...args);
    });
    listen(event_types.MESSAGE_RENDERED, injectButtonsToMessages);
    listen(event_types.CHAT_CHANGED, () => {
        selectedMessageId = null;
        lastPromptData = null;
        currentEntryList = [];
        closeCompactPopover();
        injectButtonsToMessages();
        refreshMounted();
    });
    listen(event_types.GENERATION_STARTED, refreshMounted);
    listen(getContext().event_types.GENERATE_AFTER_DATA ?? "generate_after_data", (data) => {
        lastPromptData = data;
        refreshMounted();
    });
    listen(event_types.WORLD_INFO_ACTIVATED, async (entries) => {
        const command = SlashCommandParser.commands["wi-get-timed-effect"];
        const snapshots = await Promise.all(entries.map(async (entry) => {
            const snapshot = { ...entry, type: "wi" };
            if (command) snapshot.sticky = Number.parseInt(await command.callback({ effect: "sticky", format: "number", file: `${entry.world}`, _scope: null, _abortController: null }, entry.uid), 10);
            return snapshot;
        }));
        if (isModuleEnabled("omni-block")) updateWorldInfo(snapshots);
    });
}

export function stopBackground() {
    $(document).off(".omni-block");
    $(window).off(".omni-block");
    $(".ob-trigger-btn").remove();
    $("body").removeClass("ob-hide-native-actions");
    closeCompactPopover();
    lastPromptData = null;
    currentEntryList = [];
    selectedMessageId = null;
    initialized = false;
}

export function unmount(container) { mountedContainers.delete(container); }

export function mount(container) {
    mountedContainers.add(container);
    bindEvents(container);
    render(container);
    $(container).find(".ob-panel > header h2").text("Инспектор контекста");
    $(container).find(".ob-trigger-mode legend").text("Кнопка Инспектора контекста над сообщением");
}

export function onShow(container) {
    render(container);
}
