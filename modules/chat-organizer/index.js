import { eventSource, event_types } from "../../core/stApi.js";
import { getSettings, isModuleEnabled, saveSettings } from "../../core/settingsStore.js";
import { downloadText, escapeHtml } from "../../shared/utils.js";
import { clearChatMetadata, clearFolderMetadata, compareChats, parseChatStats, setPinnedForFiles } from "./chatOrganizerCore.mjs";
import { collectUploadedImages, deleteUploadedImage, moveLegacyImage, resolveImage, restoreUploadedImages, saveUploadedImage } from "./imageStorage.js";

let initialized = false;
let isBuilding = false;
let rebuildTimeout = null;
let observer = null;
let observedPanel = null;
let startupTimer;
let chatListenerBound = false;
const STARTUP_RETRY_MS = 500;
const originalChatNames = new WeakMap();

function config() { return getSettings().chatOrganizer; }
function isOrganizerActive() { return isModuleEnabled("chat-organizer") && config().enabled; }
function save() { saveSettings(); }
function hexToRgb(hex) {
    if (!/^#[\da-f]{6}$/i.test(hex || "")) return "0,0,0";
    return `${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)}`;
}
function ensureMap(name) { return config()[name] ||= {}; }
function setValue(name, key, value) { ensureMap(name)[key] = value; save(); }
function saveImage(dataUrl) { return dataUrl?.startsWith("data:image/") ? saveUploadedImage(dataUrl) : dataUrl; }
function migrateLegacyImages() {
    const s = config(); let migrated = false;
    ["chatImages", "folderImages", "folderBgImages"].forEach((name) => Object.entries(s[name] || {}).forEach(([key, value]) => {
        const reference = moveLegacyImage(value);
        if (reference !== value) { s[name][key] = reference; migrated = true; }
    }));
    if (migrated) save();
}
function removeFolderUi() {
    const $list = $(".recentChatList");
    $("#co-folder-view .recentChat").each(function () {
        const $chat = $(this).detach().appendTo($list);
        const originalName = originalChatNames.get(this);
        if (originalName !== undefined) {
            $chat.find(".chatName span:last-child").text(originalName);
            originalChatNames.delete(this);
        }
        $chat.find(".co-tags-preview, .co-note-preview, .co-actions-menu-btn, .co-stats-inline, .co-chat-custom-image").remove();
    });
    $("#co-folder-view").remove();
    $list.show();
    if (!isOrganizerActive()) $("body").removeClass("co-organizer-pending");
}

function applyColors() {
    const s = config();
    const folderBackground = `rgba(${hexToRgb(s.folderBg)},${Number(s.bgOpacity) / 100})`;
    const accentBackground = `rgba(${hexToRgb(s.accentColor)},.5)`;
    $("#co-custom-style").remove();
    $("head").append(`<style id="co-custom-style">:root { --co-note-color: ${s.noteColor}; } #co-folder-view .co-folder { border-color: ${s.borderColor}; background: ${folderBackground}; } #co-folder-view .co-folder-header:hover, #co-folder-view .recentChat:hover, .co-context-menu-item:hover { background: ${accentBackground} !important; } #co-folder-view .recentChat { ${s.chatBorderWidth > 0 ? `border: ${s.chatBorderWidth}px ${s.chatBorderStyle} ${s.chatBorderColor} !important;` : "border: none !important;"} border-radius: ${s.chatBorderRadius}px !important; }</style>`);
}
function chatData() {
    const chats = [];
    $(".recentChatList .recentChat").each(function (index) {
        const element = $(this); const charName = element.find(".characterName").text().trim(); const dataFile = element.attr("data-file") || "";
        const originalName = element.find(".chatName span:last-child").text().trim();
        if (charName && dataFile) chats.push({ charName, dataFile, element, originalName, originalIndex: index });
    });
    const grouped = Object.create(null);
    chats.forEach((chat) => (grouped[chat.charName] ||= []).push(chat));
    const s = config();
    Object.entries(grouped).forEach(([name, items]) => items.sort((a, b) => compareChats(a, b, s, name)));
    return grouped;
}
function triggerNative(chat, selectors, errorText) {
    const target = chat.element.find(selectors).first();
    if (target.length) target.click(); else toastr?.error(errorText, "Chat Organizer");
}
function closeOverlay($root) { $root.find(".co-folder-modal-overlay, .co-actions-context-menu").remove(); }
function editDialog($root, chat, type) {
    const s = config(); const values = { rename: s.chatNames[chat.dataFile] || chat.originalName, tag: s.tags[chat.dataFile] || "", note: s.notes[chat.dataFile] || "" };
    const title = { rename: "Визуальное имя чата", tag: "Теги (через запятую)", note: "Заметка" }[type];
    const field = type === "note" ? `<textarea class="co-edit-input">${escapeHtml(values[type])}</textarea>` : `<input class="co-edit-input" value="${escapeHtml(values[type])}">`;
    const $modal = $(`<div class="co-folder-modal-overlay"><section class="co-folder-modal"><h3>${title}</h3>${field}<div class="co-folder-modal-buttons"><button type="button" data-action="clear">Очистить</button><button type="button" data-action="cancel">Отмена</button><button type="button" data-action="save">Сохранить</button></div></section></div>`).appendTo($root);
    $modal.find(".co-edit-input").trigger("focus");
    $modal.on("click", "[data-action=clear]", () => { delete s[type === "rename" ? "chatNames" : type === "tag" ? "tags" : "notes"][chat.dataFile]; save(); $modal.remove(); buildFolderUi(); }).on("click", "[data-action=cancel]", () => $modal.remove()).on("click", "[data-action=save]", () => {
        const value = $modal.find(".co-edit-input").val();
        if (type === "rename") setValue("chatNames", chat.dataFile, value || chat.originalName);
        else if (type === "tag") setValue("tags", chat.dataFile, value);
        else setValue("notes", chat.dataFile, value);
        $modal.remove(); buildFolderUi();
    });
}
function chatImageDialog($root, chat) {
    const s = config(); const stored = s.chatImages[chat.dataFile] || "";
    const $modal = $(`<div class="co-folder-modal-overlay"><section class="co-folder-modal"><h3>Изображение чата</h3><label>URL или загруженное изображение</label><div class="co-upload-row"><input id="co-chat-image" value="${escapeHtml(resolveImage(stored))}"><button type="button" data-upload="image">Загрузить</button><button type="button" data-action="clear">Очистить</button></div><div class="co-folder-modal-buttons"><button type="button" data-action="cancel">Отмена</button><button type="button" data-action="save">Сохранить</button></div></section></div>`).appendTo($root);
    $modal.on("click", "[data-upload]", async () => { const value = await pickImage(); if (value) $modal.find("#co-chat-image").val(value); });
    $modal.on("click", "[data-action=clear]", () => { deleteUploadedImage(stored); delete s.chatImages[chat.dataFile]; save(); $modal.remove(); buildFolderUi(); }).on("click", "[data-action=cancel]", () => $modal.remove()).on("click", "[data-action=save]", () => { const value = $modal.find("#co-chat-image").val().trim(); if (stored !== value) deleteUploadedImage(stored); if (value) s.chatImages[chat.dataFile] = saveImage(value); else delete s.chatImages[chat.dataFile]; save(); $modal.remove(); buildFolderUi(); });
}
function pickImage() {
    return new Promise((resolve) => {
        const input = document.createElement("input"); input.type = "file"; input.accept = "image/*";
        input.onchange = () => { const file = input.files?.[0]; if (!file) return resolve(""); const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(file); };
        input.click();
    });
}
function folderSettingsDialog($root, charName, fallbackImage) {
    const s = config(); const current = s.folderSettings[charName] || {}; const color = s.folderColors[charName] || s.folderBg; const opacity = s.folderOpacity[charName] ?? s.bgOpacity;
    const $modal = $(`<div class="co-folder-modal-overlay"><section class="co-folder-modal"><h3>Настройки папки: ${escapeHtml(charName)}</h3><label>Фоновое изображение</label><div class="co-upload-row"><input id="co-folder-bg" value="${escapeHtml(resolveImage(s.folderBgImages[charName] || ""))}"><button type="button" data-upload="bg">Загрузить</button><button type="button" data-clear="bg">Очистить</button></div><label>Цвет фона</label><input id="co-folder-color" type="color" value="${escapeHtml(color)}"><label>Прозрачность: <span id="co-folder-opacity-value">${opacity}%</span></label><input id="co-folder-opacity" type="range" min="0" max="100" value="${opacity}"><label>Аватар папки</label><div class="co-upload-row"><input id="co-folder-avatar" value="${escapeHtml(resolveImage(s.folderImages[charName] || fallbackImage || ""))}"><button type="button" data-upload="avatar">Загрузить</button><button type="button" data-clear="avatar">Очистить</button></div><label><input id="co-hide-avatar" type="checkbox" ${current.hideAvatar ? "checked" : ""}> Скрыть аватар папки</label><div class="co-folder-modal-buttons"><button type="button" data-action="reset">Сбросить папку</button><button type="button" data-action="cancel">Отмена</button><button type="button" data-action="save">Применить</button></div></section></div>`).appendTo($root);
    $modal.on("input", "#co-folder-opacity", function () { $modal.find("#co-folder-opacity-value").text(`${this.value}%`); });
    $modal.on("click", "[data-upload]", async function () { const value = await pickImage(); if (value) $modal.find(this.dataset.upload === "bg" ? "#co-folder-bg" : "#co-folder-avatar").val(value); });
    $modal.on("click", "[data-clear]", function () { $modal.find(this.dataset.clear === "bg" ? "#co-folder-bg" : "#co-folder-avatar").val(""); });
    $modal.on("click", "[data-action=reset]", () => { deleteUploadedImage(s.folderBgImages[charName]); deleteUploadedImage(s.folderImages[charName]); clearFolderMetadata(s, charName); save(); $modal.remove(); buildFolderUi(); }).on("click", "[data-action=cancel]", () => $modal.remove()).on("click", "[data-action=save]", () => {
        deleteUploadedImage(s.folderBgImages[charName]); deleteUploadedImage(s.folderImages[charName]); s.folderBgImages[charName] = saveImage($modal.find("#co-folder-bg").val().trim()); s.folderImages[charName] = saveImage($modal.find("#co-folder-avatar").val().trim()); s.folderSettings[charName] = { hideAvatar: $modal.find("#co-hide-avatar").prop("checked") };
        const selectedColor = $modal.find("#co-folder-color").val(); const selectedOpacity = Number($modal.find("#co-folder-opacity").val());
        if (selectedColor === s.folderBg) delete s.folderColors[charName]; else s.folderColors[charName] = selectedColor;
        if (selectedOpacity === s.bgOpacity) delete s.folderOpacity[charName]; else s.folderOpacity[charName] = selectedOpacity;
        save(); $modal.remove(); buildFolderUi();
    });
}
function actionsMenu($root, $wrapper, chat) {
    const existingMenu = $root.find(".co-actions-context-menu");
    if (existingMenu.length) { closeOverlay($root); return; }
    closeOverlay($root); const s = config();
    const button = $wrapper.find(".co-actions-menu-btn")[0];
    const rect = button?.getBoundingClientRect();
    const $menu = $(`<div class="co-actions-context-menu"><div class="co-context-menu-item" data-action="rename">Переименовать</div><div class="co-context-menu-item" data-action="tag">Теги</div><div class="co-context-menu-item" data-action="note">Заметка</div><div class="co-context-menu-item" data-action="image">Изображение</div><div class="co-context-menu-item" data-action="clear-metadata">Очистить оформление</div><div class="co-context-menu-divider"></div><div class="co-context-menu-item" data-action="pin">${s.pinned[chat.dataFile] ? "Открепить" : "Закрепить"}</div><div class="co-context-menu-divider"></div><div class="co-context-menu-item" data-action="native-rename">Системное имя</div><div class="co-context-menu-item" data-action="delete">Удалить чат</div></div>`).appendTo($root);
    if (rect) {
        const top = Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 360));
        const left = Math.max(8, Math.min(rect.right - 185, window.innerWidth - 193));
        $menu.css({ top, left });
    }
    $menu.on("click", "[data-action]", function (event) { event.stopPropagation(); const action = this.dataset.action; if (["rename", "tag", "note"].includes(action)) editDialog($root, chat, action); else if (action === "image") chatImageDialog($root, chat); else if (action === "clear-metadata") { deleteUploadedImage(s.chatImages[chat.dataFile]); clearChatMetadata(s, chat.dataFile); save(); buildFolderUi(); } else if (action === "pin") { s.pinned[chat.dataFile] = !s.pinned[chat.dataFile]; save(); buildFolderUi(); } else if (action === "native-rename") triggerNative(chat, ".chat_edit, .edit_chat, .ch_edit, [title='Edit chat name'], .chatActions .fa-pen-to-square", "Не удалось найти кнопку переименования"); else triggerNative(chat, ".delete_chat, .chat_delete, .ch_del, [title='Delete chat'], .chatActions .fa-trash", "Не удалось найти кнопку удаления"); $menu.remove(); });
}
function mobileEditor($root, charName, chats) {
    const s = config(); const rows = chats.map((chat) => `<div class="co-mobile-editor-row" data-file="${escapeHtml(chat.dataFile)}"><span>${s.pinned[chat.dataFile] ? "📌 " : ""}${escapeHtml(s.chatNames[chat.dataFile] || chat.originalName)}</span><div class="co-mobile-editor-actions"><i data-action="rename" class="fa-solid fa-pen"></i><i data-action="tag" class="fa-solid fa-tags"></i><i data-action="note" class="fa-solid fa-note-sticky"></i><i data-action="image" class="fa-solid fa-image"></i><i data-action="clear-metadata" class="fa-solid fa-eraser"></i><i data-action="pin" class="fa-solid fa-thumbtack"></i><i data-action="native-rename" class="fa-solid fa-file-signature"></i><i data-action="delete" class="fa-solid fa-trash"></i></div></div>`).join("");
    const $modal = $(`<div class="co-folder-modal-overlay"><section class="co-folder-modal"><h3>Управление: ${escapeHtml(charName)}</h3><div class="co-mobile-editor-list">${rows}</div><div class="co-folder-modal-buttons"><button type="button" data-action="close">Готово</button></div></section></div>`).appendTo($root);
    $modal.on("click", "[data-action=close]", () => { $modal.remove(); buildFolderUi(); }).on("click", ".co-mobile-editor-actions [data-action]", function () { const chat = chats.find((item) => item.dataFile === $(this).closest("[data-file]").data("file")); const action = this.dataset.action; if (["rename", "tag", "note"].includes(action)) editDialog($root, chat, action); else if (action === "image") chatImageDialog($root, chat); else if (action === "clear-metadata") { deleteUploadedImage(s.chatImages[chat.dataFile]); clearChatMetadata(s, chat.dataFile); save(); $modal.remove(); mobileEditor($root, charName, chats); } else if (action === "pin") { s.pinned[chat.dataFile] = !s.pinned[chat.dataFile]; save(); $modal.remove(); mobileEditor($root, charName, chats); } else if (action === "native-rename") triggerNative(chat, ".chat_edit, .edit_chat, .ch_edit, [title='Edit chat name'], .chatActions .fa-pen-to-square", "Не удалось найти кнопку переименования"); else triggerNative(chat, ".delete_chat, .chat_delete, .ch_del, [title='Delete chat'], .chatActions .fa-trash", "Не удалось найти кнопку удаления"); });
}
function buildFolderUi() {
    if (!isOrganizerActive() || isBuilding) return;
    // Tavern may temporarily remove its list while refreshing the chat panel.
    if (!$(".recentChatList").length) { $("body").removeClass("co-organizer-pending"); return false; }
    isBuilding = true;
    try {
        return buildFolderContents();
    } finally {
        isBuilding = false;
        $("body").removeClass("co-organizer-pending");
    }
}
function buildFolderContents() {
    removeFolderUi();
    const $list = $(".recentChatList"); const grouped = chatData(); const s = config();
    if (!Object.keys(grouped).length) { $list.show(); $("body").removeClass("co-organizer-pending"); return false; }
    const $view = $(`<div id="co-folder-view"><div class="co-search-container"><input class="co-search-input" type="search" placeholder="Поиск по имени, тегам и заметкам"><i class="fa-solid fa-search co-search-icon"></i></div><div id="co-bulk-panel" class="co-hidden"><span>Выбрано: <strong id="co-bulk-count">0</strong></span><input id="co-bulk-tag-input" placeholder="Теги через запятую"><button class="co-bulk-btn" data-bulk="tag" type="button">Теги</button><button class="co-bulk-btn" data-bulk="pin" data-pinned="true" type="button">Закрепить</button><button class="co-bulk-btn" data-bulk="pin" data-pinned="false" type="button">Открепить</button><button class="co-bulk-btn" data-bulk="clear" type="button">Сбросить</button></div></div>`);
    const mobile = (window.innerWidth <= 768 || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent)) && s.mobileMode === "mobile";
    Object.entries(grouped).forEach(([charName, chats]) => {
        const settings = s.folderSettings[charName] || {}; const color = s.folderColors[charName]; const opacity = s.folderOpacity[charName] ?? s.bgOpacity; const image = resolveImage(s.folderImages[charName]) || chats[0].element.find("img").attr("src") || ""; const background = resolveImage(s.folderBgImages[charName]); const mode = s.folderSort[charName] || "custom";
        const $folder = $(`<section class="co-folder" style="${color ? `border-color:${color};background:rgba(${hexToRgb(color)},${opacity / 100})` : ""}">${background ? `<div class="co-folder-bg-image" style="background-image:url('${escapeHtml(background)}')"></div>` : ""}<header class="co-folder-header">${settings.hideAvatar ? "" : `<img class="co-folder-avatar" src="${escapeHtml(image)}">`}<span class="co-folder-name">${escapeHtml(charName)}</span><span class="co-folder-count">${chats.length}</span><span class="co-folder-controls">${mobile ? '<i class="fa-solid fa-list-check co-mobile-edit-btn"></i>' : ""}<i class="fa-solid ${mode === "alpha" ? "fa-font" : mode === "date" ? "fa-calendar" : "fa-sort"} co-sort-btn"></i><i class="fa-solid fa-gear co-folder-settings-btn"></i><i class="fa-solid fa-chevron-down co-folder-arrow"></i></span></header><div class="co-folder-chats"></div></section>`);
        $folder.find(".co-folder-header").on("click", (event) => { if (!$(event.target).closest(".co-folder-controls").length) $folder.toggleClass("co-open"); });
        $folder.find(".co-sort-btn").on("click", () => { s.folderSort[charName] = mode === "custom" ? "date" : mode === "date" ? "alpha" : "custom"; save(); buildFolderUi(); });
        $folder.find(".co-folder-settings-btn").on("click", () => folderSettingsDialog($view, charName, image));
        $folder.find(".co-mobile-edit-btn").on("click", () => mobileEditor($view, charName, chats));
        const $chats = $folder.find(".co-folder-chats");
        chats.forEach((chat) => {
            const tags = (s.tags[chat.dataFile] || "").split(",").map((tag) => tag.trim()).filter(Boolean); const note = s.notes[chat.dataFile] || ""; const displayName = s.chatNames[chat.dataFile] || chat.originalName;
            if (displayName !== chat.originalName) {
                originalChatNames.set(chat.element[0], chat.originalName);
                chat.element.find(".chatName span:last-child").text(displayName);
            }
            const $wrapper = $(`<div class="co-chat-wrapper" draggable="${mode === "custom"}" data-file="${escapeHtml(chat.dataFile)}"><input class="co-bulk-checkbox" type="checkbox" value="${escapeHtml(chat.dataFile)}"></div>`); chat.element.detach().appendTo($wrapper);
            const nativeMessageCount = chat.element.find(".chatStats .counterBlock small").first().text().trim();
            const statsText = chat.element.find(".chatStats").text() || chat.element.text(); const stats = parseChatStats(statsText);
            if (nativeMessageCount) stats.messages = parseChatStats(nativeMessageCount).messages;
            chat.element.find(".chatDate").append(`<span class="co-stats-inline"><i class="fa-solid fa-message"></i> ${escapeHtml(stats.messages)}${stats.size ? ` <i class="fa-solid fa-hard-drive"></i> ${escapeHtml(stats.size)}` : ""}</span>`);
            chat.element.find(".recentChatInfo").append(`<div class="co-tags-preview">${tags.map((tag) => `<span class="co-tag">${escapeHtml(tag)}</span>`).join("")}</div><div class="co-note-preview ${note ? "" : "co-hidden"}">${escapeHtml(note)}</div>`);
            const imageUrl = resolveImage(s.chatImages[chat.dataFile]); if (imageUrl) chat.element.append(`<img class="co-chat-custom-image" src="${escapeHtml(imageUrl)}">`);
            if (!mobile) $("<button class='co-actions-menu-btn' type='button'><i class='fa-solid fa-ellipsis-vertical'></i></button>").appendTo(chat.element).on("click", (event) => { event.stopPropagation(); actionsMenu($view, $wrapper, chat); });
            $wrapper.on("dragstart", (event) => event.originalEvent.dataTransfer.setData("text/plain", chat.dataFile)).on("dragover", (event) => { event.preventDefault(); $wrapper.addClass("co-drag-over"); }).on("dragleave dragend", () => $wrapper.removeClass("co-drag-over")).on("drop", (event) => {
                event.preventDefault();
                const source = event.originalEvent.dataTransfer.getData("text/plain");
                if (!source || source === chat.dataFile || !chats.some((item) => item.dataFile === source)) return;
                const files = chats.map((item) => item.dataFile);
                const order = [...new Set([...(s.customOrder[charName] || []), ...files])].filter((file) => files.includes(file));
                order.splice(order.indexOf(source), 1);
                order.splice(order.indexOf(chat.dataFile), 0, source);
                s.customOrder[charName] = order; save(); buildFolderUi();
            });
            $chats.append($wrapper);
        });
        $view.append($folder);
    });
    $view.on("input", ".co-search-input", function () { const query = this.value.trim().toLowerCase(); $view.find(".co-folder").each(function () { const $folder = $(this); let shown = 0; $folder.find(".co-chat-wrapper").each(function () { const $chat = $(this); const match = $chat.text().toLowerCase().includes(query); $chat.toggle(match); shown += Number(match); }); $folder.toggle(Boolean(shown)); if (query && shown) $folder.addClass("co-open"); }); });
    $view.on("change", ".co-bulk-checkbox", () => { const count = $view.find(".co-bulk-checkbox:checked").length; $view.find("#co-bulk-count").text(count); $view.find("#co-bulk-panel").toggleClass("co-hidden", !count); });
    $view.on("click", "[data-bulk]", function () { const selected = $view.find(".co-bulk-checkbox:checked").map((_, el) => el.value).get(); if (this.dataset.bulk === "clear") { $view.find(".co-bulk-checkbox").prop("checked", false).trigger("change"); return; } if (this.dataset.bulk === "pin") setPinnedForFiles(s.pinned, selected, this.dataset.pinned === "true"); else { const additions = $view.find("#co-bulk-tag-input").val().split(",").map((tag) => tag.trim()).filter(Boolean); if (!additions.length) return toastr?.warning("Введите теги для добавления", "Chat Organizer"); selected.forEach((file) => { const tags = (s.tags[file] || "").split(",").map((tag) => tag.trim()).filter(Boolean); additions.forEach((tag) => { if (!tags.includes(tag)) tags.push(tag); }); s.tags[file] = tags.join(", "); }); } save(); buildFolderUi(); });
    $list.hide().after($view); $("body").removeClass("co-organizer-pending"); applyColors(); return true;
}
function scheduleRebuild(delay = 150) { if (!isOrganizerActive() || isBuilding) return; clearTimeout(rebuildTimeout); rebuildTimeout = setTimeout(buildFolderUi, delay); }
function hasNativeChats() { return $(".recentChatList .recentChat").length > 0; }
function waitForInitialChats() {
    clearTimeout(startupTimer);
    if (!initialized || !isOrganizerActive()) return;
    // The panel can appear late or be replaced by Tavern/another extension.
    const panel = document.getElementById("rm_chats_tab");
    if (panel !== observedPanel) {
        observer?.disconnect();
        observer = null;
        observedPanel = panel;
        if (panel) {
            observer = new MutationObserver((records) => { if (nativeChatsWereAdded(records)) scheduleRebuild(200); });
            observer.observe(panel, { childList: true, subtree: true });
        }
    }
    // Keep a lightweight recovery check even after the first successful build.
    // A healthy folder view has moved all native cards out of the source list.
    try {
        if (hasNativeChats()) buildFolderUi();
        else if (!$("#co-folder-view").length) $("body").removeClass("co-organizer-pending");
    } finally {
        startupTimer = setTimeout(waitForInitialChats, STARTUP_RETRY_MS);
    }
}
function nativeChatsWereAdded(records) {
    return records.some((record) => [...record.addedNodes].some((node) => {
        if (node.nodeType !== 1) return false;
        if (node.matches?.(".recentChat") && node.parentElement?.closest(".recentChatList")) return true;
        return Boolean(node.querySelector?.(".recentChatList .recentChat"));
    }));
}
function render(container) {
    const s = config(); $(container).html(`<section class="co-panel"><h2>Chat Organizer</h2><p>Группирует нативный список чатов Tavern по персонажам. Здесь находятся настройки, импорт и экспорт; сами папки остаются в основной панели чатов.</p><label><input id="co-enabled" type="checkbox" ${s.enabled ? "checked" : ""}> Включить Chat Organizer</label><div class="co-settings-grid"><label class="co-setting">Цвет границ папок<input id="co-border-color" type="color" value="${s.borderColor}"></label><label class="co-setting">Базовый фон папок<input id="co-folder-bg" type="color" value="${s.folderBg}"></label><label class="co-setting">Прозрачность фона: <span id="co-bg-opacity-value">${s.bgOpacity}%</span><input id="co-bg-opacity" type="range" min="0" max="100" value="${s.bgOpacity}"></label><label class="co-setting">Цвет при наведении<input id="co-accent-color" type="color" value="${s.accentColor}"></label><label class="co-setting">Цвет заметок и тегов<input id="co-note-color" type="color" value="${s.noteColor}"></label><label class="co-setting">Режим на мобильных<select id="co-mobile-mode"><option value="desktop" ${s.mobileMode === "desktop" ? "selected" : ""}>ПК: меню чата</option><option value="mobile" ${s.mobileMode === "mobile" ? "selected" : ""}>Телефон: менеджер папки</option></select></label></div><section class="co-border-settings"><h3>Границы карточек чатов</h3><label>Радиус: <span id="co-radius-value">${s.chatBorderRadius}px</span><input id="co-radius" type="range" min="0" max="20" value="${s.chatBorderRadius}"></label><label>Толщина: <span id="co-width-value">${s.chatBorderWidth}px</span><input id="co-width" type="range" min="0" max="4" step=".5" value="${s.chatBorderWidth}"></label><label>Цвет<input id="co-chat-border-color" type="color" value="${s.chatBorderColor}"></label><label>Стиль<select id="co-chat-border-style"><option value="solid">Сплошная</option><option value="dashed">Пунктирная</option><option value="dotted">Точечная</option><option value="double">Двойная</option></select></label></section><div class="co-actions"><button id="co-refresh" class="menu_button" type="button">Обновить папки</button><button id="co-export" class="menu_button" type="button">Экспорт</button><label class="menu_button" for="co-import">Импорт</label><input id="co-import" type="file" accept="application/json,.json" hidden></div></section>`);
    $(container).find("#co-chat-border-style").val(s.chatBorderStyle);
}
function bindControls(container) {
    const $container = $(container);
    $container.on("change", "#co-enabled", function () {
        config().enabled = this.checked; save();
        if (this.checked) { buildFolderUi(); waitForInitialChats(); }
        else { clearTimeout(startupTimer); removeFolderUi(); }
    });
    $container.on("input change", "#co-border-color, #co-folder-bg, #co-accent-color, #co-note-color, #co-bg-opacity, #co-radius, #co-width, #co-chat-border-color, #co-chat-border-style, #co-mobile-mode", function () { const s = config(); s.borderColor = $container.find("#co-border-color").val(); s.folderBg = $container.find("#co-folder-bg").val(); s.accentColor = $container.find("#co-accent-color").val(); s.noteColor = $container.find("#co-note-color").val(); s.bgOpacity = Number($container.find("#co-bg-opacity").val()); s.chatBorderRadius = Number($container.find("#co-radius").val()); s.chatBorderWidth = Number($container.find("#co-width").val()); s.chatBorderColor = $container.find("#co-chat-border-color").val(); s.chatBorderStyle = $container.find("#co-chat-border-style").val(); s.mobileMode = $container.find("#co-mobile-mode").val(); $container.find("#co-bg-opacity-value").text(`${s.bgOpacity}%`); $container.find("#co-radius-value").text(`${s.chatBorderRadius}px`); $container.find("#co-width-value").text(`${s.chatBorderWidth}px`); save(); applyColors(); buildFolderUi(); });
    $container.on("click", "#co-refresh", () => { buildFolderUi(); toastr?.success("Папки обновлены", "Chat Organizer"); });
    $container.on("click", "#co-export", () => downloadText("chat-organizer-backup.json", JSON.stringify({ settings: config(), images: collectUploadedImages(config()) }, null, 2), "application/json;charset=utf-8"));
    $container.on("change", "#co-import", function () { const file = this.files?.[0]; if (!file) return; const reader = new FileReader(); reader.onload = () => { try { const backup = JSON.parse(reader.result); const imported = backup.settings || backup; Object.assign(config(), imported); restoreUploadedImages(backup.images); migrateLegacyImages(); save(); removeFolderUi(); render(container); buildFolderUi(); toastr?.success("Настройки импортированы", "Chat Organizer"); } catch { toastr?.error("Ошибка чтения файла", "Chat Organizer"); } }; reader.readAsText(file); this.value = ""; });
}
export function initBackground() {
    if (initialized) return; initialized = true; migrateLegacyImages();
    if (isOrganizerActive()) $("body").addClass("co-organizer-pending");
    if (!chatListenerBound) {
        chatListenerBound = true;
        eventSource.on(event_types.CHAT_CHANGED, () => {
            if (!isOrganizerActive()) return;
            $("body").addClass("co-organizer-pending");
            scheduleRebuild(500);
        });
    }
    startupTimer = setTimeout(waitForInitialChats, 0);
}
export function stopBackground() {
    initialized = false;
    clearTimeout(startupTimer);
    clearTimeout(rebuildTimeout);
    observer?.disconnect();
    observer = null;
    observedPanel = null;
    if ($("#co-folder-view").length) removeFolderUi();
    $("body").removeClass("co-organizer-pending");
    $("#co-custom-style").remove();
}
export function mount(container) { render(container); bindControls(container); buildFolderUi(); }
export function onShow(container) { render(container); }
