import { eventSource, event_types, getContext, getPastCharacterChats, getRequestHeaders } from "../../core/stApi.js";
import { getSettings, isModuleEnabled, saveSettings } from "../../core/settingsStore.js";
import { escapeHtml } from "../../shared/utils.js";
import { mapWithConcurrency, normalizeBackgrounds } from "./autoStyleCore.mjs";

const THEME_SELECT_ID = "#themes";
const BG_ELEMENT_ID = "#bg1";
const mountedContainers = new Set();
let cachedBackgrounds = null;
let initialized = false;
const resetStyle = { theme: null, background: null };

function config() {
    return getSettings().autoStyle;
}

function ensureBindingStructure(chatId) {
    const bindings = config().chatBindings;
    if (!bindings[chatId]) {
        bindings[chatId] = { theme: {}, background: {} };
    } else if (!bindings[chatId].theme || !bindings[chatId].background || typeof bindings[chatId].theme !== "object" || typeof bindings[chatId].background !== "object") {
        const old = bindings[chatId];
        bindings[chatId] = {
            theme: { name: old.theme || null, active: Boolean(old.theme) },
            background: { name: old.background || null, active: Boolean(old.background) },
        };
    }
    return bindings[chatId];
}

function getCurrentChatId() {
    const context = getContext();
    return context?.chatId ?? context?.getCurrentChatId?.() ?? null;
}

async function getAllCharactersWithChats() {
    const context = getContext();
    const characters = context?.characters || [];
    return mapWithConcurrency(characters, 6, async (character, index) => {
        let chats = [];
        try {
            chats = await getPastCharacterChats(index) || [];
        } catch (error) {
            console.warn("[ST-Inkwell Auto Style] Не удалось получить список чатов персонажа", error);
            if (character.chat) chats = [{ file_id: character.chat }];
        }
        return {
            name: character.name,
            chats: chats.map((chat) => chat.file_id ?? chat.file_name ?? chat.name ?? chat.id).filter(Boolean),
        };
    });
}

function getAllThemes() {
    return $(`${THEME_SELECT_ID} option`).map((_, option) => $(option).text().trim()).get().filter(Boolean);
}

function applyThemeByName(themeName) {
    const select = $(THEME_SELECT_ID);
    if (!select.length) return false;
    const option = select.find("option").filter((_, option) => $(option).text().trim() === themeName).first();
    if (!option.length) {
        console.warn(`[ST-Inkwell Auto Style] Темы "${themeName}" больше нет в списке`);
        return false;
    }
    select.val(option.val()).trigger("change");
    return true;
}

function collectBackgroundsFromPanel() {
    const backgrounds = new Set();
    $(".thumbnail-clipper").each(function () {
        const match = ($(this).attr("style") || "").match(/thumbnail\?type=bg&file=([^"')]+)/);
        if (match) backgrounds.add(decodeURIComponent(match[1]));
    });
    $("#Backgrounds img, .bg-preview-item img, [class*='bg-preview'] img").each(function () {
        const match = ($(this).attr("src") || "").match(/file=([^&]+)/);
        if (match) backgrounds.add(decodeURIComponent(match[1]));
    });
    $(".bg_example_img .thumbnail-clipper").each(function () {
        const match = ($(this).attr("style") || "").match(/file=([^&"']+)/);
        if (match) backgrounds.add(decodeURIComponent(match[1]));
    });
    if (!backgrounds.size) {
        const match = $(BG_ELEMENT_ID).css("background-image")?.match(/\/backgrounds\/([^"')?]+)/);
        if (match) backgrounds.add(decodeURIComponent(match[1]));
    }
    return [...backgrounds].sort();
}

async function refreshBackgrounds() {
    try {
        const response = await fetch("/api/backgrounds/all", {
            method: "POST",
            headers: getRequestHeaders(),
            body: JSON.stringify({}),
        });
        if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
        cachedBackgrounds = normalizeBackgrounds(await response.json());
    } catch (error) {
        console.warn("[ST-Inkwell Auto Style] Не удалось загрузить фоны через API, используется список из панели", error);
        cachedBackgrounds = collectBackgroundsFromPanel();
    }
    return cachedBackgrounds;
}

function getAllBackgrounds() {
    if (cachedBackgrounds?.length) return cachedBackgrounds;
    cachedBackgrounds = collectBackgroundsFromPanel();
    return cachedBackgrounds;
}

function applyBackgroundByName(file) {
    if (!file) return false;
    const background = $(BG_ELEMENT_ID);
    if (!background.length) {
        console.warn(`[ST-Inkwell Auto Style] Не найден элемент ${BG_ELEMENT_ID}`);
        return false;
    }
    background.css("background-image", `url("/backgrounds/${encodeURIComponent(file)}")`);
    return true;
}

function applyBindingForChat(chatId) {
    const binding = chatId && config().chatBindings[chatId];
    const themeBound = binding?.theme?.active && binding.theme.name;
    const backgroundBound = binding?.background?.active && binding.background.name;
    if (themeBound) {
        if (resetStyle.theme === null) resetStyle.theme = $(THEME_SELECT_ID).val();
        applyThemeByName(binding.theme.name);
    } else if (config().resetUnbound && resetStyle.theme) {
        applyThemeByName(resetStyle.theme);
    }
    if (backgroundBound) {
        if (resetStyle.background === null) resetStyle.background = $(BG_ELEMENT_ID).css("background-image");
        applyBackgroundByName(binding.background.name);
    } else if (config().resetUnbound && resetStyle.background !== null) {
        $(BG_ELEMENT_ID).css("background-image", resetStyle.background);
    }
}

function setBinding(chatId, type, value) {
    ensureBindingStructure(chatId)[type] = { name: value, active: true };
    saveSettings();
}

function unsetBinding(chatId, type) {
    ensureBindingStructure(chatId)[type].active = false;
    saveSettings();
}

function selectHtml(type, chatId, currentValue) {
    const options = type === "theme" ? getAllThemes() : getAllBackgrounds();
    if (!options.length && type === "background") {
        return `<select class="as-select" data-type="${type}" data-chat-id="${escapeHtml(chatId)}" disabled><option value="">-- откройте панель фонов ST --</option></select>`;
    }
    const label = type === "theme" ? "-- тема --" : "-- фон --";
    return `<select class="as-select" data-type="${type}" data-chat-id="${escapeHtml(chatId)}"><option value="">${label}</option>${options.map((name) => `<option value="${escapeHtml(name)}" ${name === currentValue ? "selected" : ""}>${escapeHtml(name)}</option>`).join("")}</select>`;
}

function bindButtonHtml(chatId, type, active) {
    const label = type === "theme" ? "тему" : "фон";
    return `<button class="as-bind-button ${active ? "is-active" : ""}" data-chat-id="${escapeHtml(chatId)}" data-type="${type}" type="button" title="${active ? `Отвязать ${label}` : `Привязать ${label}`}"><i class="fa-solid fa-${active ? "link-slash" : "link"}" aria-hidden="true"></i><span class="visually-hidden">${active ? `Отвязать ${label}` : `Привязать ${label}`}</span></button>`;
}

async function render(container) {
    const $container = $(container);
    $container.html(`<div class="as-panel"><header><h2>Auto Chat Style</h2><p>Привяжите тему и фон отдельно к каждому чату. Стиль будет применяться при переключении чата.</p><label class="as-reset-option"><input id="as-reset-unbound" type="checkbox" ${config().resetUnbound ? "checked" : ""}> Сбрасывать компоненты стиля, не привязанные к открытому чату</label><button id="as-refresh-backgrounds" class="menu_button" type="button"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Обновить список фонов</button></header><div id="as-content" class="as-content">Загрузка списка чатов...</div></div>`);
    try {
        const characters = await getAllCharactersWithChats();
        if (!mountedContainers.has(container)) return;
        const content = characters.length ? characters.map((character) => `<section class="as-character"><h3><i class="fa-solid fa-user" aria-hidden="true"></i> ${escapeHtml(character.name || "Без имени")}</h3><div class="as-chats">${character.chats.length ? character.chats.map((chatId) => {
            const binding = ensureBindingStructure(chatId);
            const shortName = String(chatId).replace(`${character.name || ""} - `, "");
            return `<article class="as-chat"><strong title="${escapeHtml(chatId)}"><i class="fa-solid fa-comments" aria-hidden="true"></i> ${escapeHtml(shortName)}</strong><div class="as-control"><span>Тема</span>${selectHtml("theme", chatId, binding.theme?.name || "")}${bindButtonHtml(chatId, "theme", binding.theme?.active)}</div><div class="as-control"><span>Фон</span>${selectHtml("background", chatId, binding.background?.name || "")}${bindButtonHtml(chatId, "background", binding.background?.active)}</div></article>`;
        }).join("") : `<p class="as-empty">Чатов пока нет.</p>`}</div></section>`).join("") : `<p class="as-empty">Персонажей пока нет.</p>`;
        $container.find("#as-content").html(content);
    } catch (error) {
        console.error("[ST-Inkwell Auto Style]", error);
        $container.find("#as-content").text(`Не удалось загрузить список чатов: ${error.message}`);
    }
}

function bindEvents(container) {
    const $container = $(container);
    $container.on("click", "#as-refresh-backgrounds", async () => {
        await refreshBackgrounds();
        await render(container);
    });
    $container.on("change", "#as-reset-unbound", function () {
        config().resetUnbound = this.checked;
        saveSettings();
    });
    $container.on("click", ".as-bind-button", function () {
        const button = $(this);
        const chatId = String(button.data("chat-id"));
        const type = button.data("type");
        if (button.hasClass("is-active")) {
            unsetBinding(chatId, type);
            toastr.info(type === "theme" ? "Тема отвязана" : "Фон отвязан", "Auto Chat Style");
        } else {
            const value = $container.find(".as-select").filter(function () {
                return String($(this).data("chat-id")) === chatId && $(this).data("type") === type;
            }).val();
            if (!value) {
                toastr.warning(type === "theme" ? "Сначала выберите тему." : "Сначала выберите фон.", "Auto Chat Style");
                return;
            }
            setBinding(chatId, type, value);
            toastr.success(type === "theme" ? "Тема привязана" : "Фон привязан", "Auto Chat Style");
        }
        void render(container);
    });
}

export function initBackground() {
    if (initialized) {
        applyBindingForChat(getCurrentChatId());
        return;
    }
    initialized = true;
    eventSource.on(event_types.CHAT_CHANGED, () => {
        if (!isModuleEnabled("auto-style")) return;
        setTimeout(() => {
            if (!isModuleEnabled("auto-style")) return;
            applyBindingForChat(getCurrentChatId());
            for (const container of mountedContainers) void render(container);
        }, 500);
    });
    applyBindingForChat(getCurrentChatId());
}

export function unmount(container) { mountedContainers.delete(container); }

export function mount(container) {
    mountedContainers.add(container);
    bindEvents(container);
    void refreshBackgrounds().then(() => render(container));
}

export function onShow(container) {
    void refreshBackgrounds().then(() => render(container));
}
