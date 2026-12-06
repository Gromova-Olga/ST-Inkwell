import { t } from "../../core/i18n.js";
import { getAllLorebooks } from "./state.js";
import { escapeHtml } from "../../shared/utils.js";

export const openFolders = new Set();
export const openBooksSections = new Set();
export const openChatsSections = new Set();
export const openCharChats = new Set();

export function renderFolderTree(parentId, settings, allChats, boundFolders) {
    const children = settings.folders.filter((f) => (f.parentId || null) === parentId);
    if (children.length === 0) return "";

    return children.map((f) => {
        const books = Object.entries(settings.assignments)
            .filter(([, folders]) => folders.includes(f.id))
            .map(([name]) => name);
        const isBound = boundFolders.includes(f.id);

        const availableBooks = getAllLorebooks();
        const isBooksOpen = openBooksSections.has(f.id);
        const booksHtml = availableBooks.length
            ? availableBooks.map(({ name }) => {
                const isAssigned = books.includes(name);
                return `<div class="lf-book-item${isAssigned ? " lf-book-item--assigned" : ""}" ${isAssigned ? 'draggable="true"' : ""} data-book-name="${escapeHtml(name)}">
                    <i class="fa-solid fa-book lf-book-item-icon" aria-hidden="true"></i>
                    <span class="lf-book-name">${escapeHtml(name)}</span>
                    <button class="lf-book-binding-action ${isAssigned ? "lf-book-remove" : "lf-book-add"}" type="button" data-book-name="${escapeHtml(name)}" data-folder-id="${f.id}" title="${t(isAssigned ? "folders.unbind" : "folders.add_book")}" aria-label="${t(isAssigned ? "folders.unbind" : "folders.add_book")}">
                        <i class="fa-solid ${isAssigned ? "fa-minus" : "fa-plus"}" aria-hidden="true"></i>
                    </button>
                </div>`;
            }).join("")
            : `<div class="lf-no-books">${t("folders.no_books_tip")}</div>`;

        const charMap = Object.create(null);
        allChats.forEach((c) => {
            if (!charMap[c.charName]) charMap[c.charName] = [];
            charMap[c.charName].push(c);
        });

        const charsHtml = Object.entries(charMap).map(([charName, chats]) => {
            const chatsHtml = chats.map((c) => {
                const isChatBound = (settings.chatBindings[c.chatId] || []).includes(f.id);
                return `<div class="lf-chat-item"><span class="lf-chat-name">${escapeHtml(String(c.chatId ?? "").replace(charName + " - ", ""))}</span>
                <button class="lf-btn-chat-bind ${isChatBound ? "lf-active" : ""}" type="button" data-folder-id="${f.id}" data-chat-id="${escapeHtml(c.chatId)}" title="${t(isChatBound ? "folders.unbind" : "folders.bind")}" aria-label="${t(isChatBound ? "folders.unbind" : "folders.bind")}"><i class="fa-solid ${isChatBound ? "fa-link-slash" : "fa-link"}" aria-hidden="true"></i><span>${t(isChatBound ? "folders.unbind" : "folders.bind")}</span></button></div>`;
            }).join("");
            const isCharOpen = openCharChats.has(`${f.id}_${charName}`);
            return `<div class="lf-char-group"><button class="lf-char-header" type="button" data-folder-id="${f.id}" data-char="${escapeHtml(charName)}" aria-expanded="${isCharOpen}"><span class="lf-disclosure-icon"><i class="fa-solid ${isCharOpen ? "fa-chevron-down" : "fa-chevron-right"}" aria-hidden="true"></i></span><span class="lf-char-name">${escapeHtml(charName)}</span></button>
            <div class="lf-char-chats" ${isCharOpen ? "" : 'hidden'}>${chatsHtml}</div></div>`;
        }).join("");

        const isOpen = openFolders.has(f.id);
        const isChatsOpen = openChatsSections.has(f.id);

        const folderIcon = f.icon || "fa-folder";
        return `<div class="lf-folder-item ${isBound ? "lf-bound" : ""}" draggable="true" data-folder-id="${f.id}" style="--lf-folder-color:${f.color || "var(--stt-ink-accent)"}">
            <div class="lf-folder-header">
                <i class="fa-solid ${folderIcon} lf-folder-icon" aria-hidden="true"></i>
                <span class="lf-folder-name">${escapeHtml(f.name)}</span>
                <span class="lf-folder-binding-state ${isBound ? "lf-active" : ""}" title="${t(isBound ? "folders.unbind" : "folders.bind_chat")}"><i class="fa-solid ${isBound ? "fa-link" : "fa-link-slash"}" aria-hidden="true"></i><span>${isBound ? t("folders.bind") : ""}</span></span>
                <button class="lf-folder-expand" type="button" aria-expanded="${isOpen}" title="${isOpen ? "Свернуть" : "Развернуть"}"><i class="fa-solid ${isOpen ? "fa-chevron-up" : "fa-chevron-down"}" aria-hidden="true"></i></button>
            </div>
            <div class="lf-folder-contents" data-folder-id="${f.id}" ${isOpen ? "" : 'hidden'}>
                <div class="lf-folder-action-strip">
                    <button class="lf-btn-add-subfolder" type="button" title="${t("folders.add_subfolder")}" aria-label="${t("folders.add_subfolder")}" data-folder-id="${f.id}"><i class="fa-solid fa-folder-plus" aria-hidden="true"></i></button>
                    <button class="lf-btn-bind ${isBound ? "lf-active" : ""}" type="button" title="${t("folders.bind_chat")}" aria-label="${t("folders.bind_chat")}" data-folder-id="${f.id}"><i class="fa-solid ${isBound ? "fa-link-slash" : "fa-link"}" aria-hidden="true"></i></button>
                    <input type="color" class="lf-color-picker" data-folder-id="${f.id}" value="${f.color || "#00aeb8"}" tabindex="-1">
                    <button class="lf-btn-color" type="button" title="${t("folders.color_folder")}" aria-label="${t("folders.color_folder")}" data-folder-id="${f.id}"><i class="fa-solid fa-palette" aria-hidden="true"></i></button>
                    <button class="lf-btn-icon" type="button" title="${t("folders.folder_icon")}" aria-label="${t("folders.folder_icon")}" data-folder-id="${f.id}"><i class="fa-solid ${folderIcon}" aria-hidden="true"></i></button>
                    <button class="lf-btn-add-book" type="button" title="${t("folders.add_book")}" aria-label="${t("folders.add_book")}" data-folder-id="${f.id}"><i class="fa-solid fa-plus" aria-hidden="true"></i></button>
                    <button class="lf-btn-rename" type="button" title="${t("folders.rename")}" aria-label="${t("folders.rename")}" data-folder-id="${f.id}"><i class="fa-solid fa-pen" aria-hidden="true"></i></button>
                    <button class="lf-btn-delete lf-btn-delete--danger" type="button" title="${t("folders.delete")}" aria-label="${t("folders.delete")}" data-folder-id="${f.id}"><i class="fa-solid fa-trash" aria-hidden="true"></i></button>
                </div>
                <div class="lf-subfolders-list">${renderFolderTree(f.id, settings, allChats, boundFolders)}</div>
                <section class="lf-binding-section">
                    <button class="lf-binding-toggle lf-books-toggle" type="button" data-folder-id="${f.id}" aria-expanded="${isBooksOpen}"><span><i class="fa-solid fa-book" aria-hidden="true"></i> ${t("folders.lorebook_bindings")}</span><i class="fa-solid ${isBooksOpen ? "fa-chevron-up" : "fa-chevron-down"}" aria-hidden="true"></i></button>
                    <div class="lf-books-section" data-folder-id="${f.id}" ${isBooksOpen ? "" : 'hidden'}>${booksHtml}</div>
                </section>
                <section class="lf-binding-section">
                    <button class="lf-binding-toggle lf-chats-toggle" type="button" data-folder-id="${f.id}" aria-expanded="${isChatsOpen}"><span><i class="fa-solid fa-comments" aria-hidden="true"></i> ${t("folders.chat_bindings")}</span><i class="fa-solid ${isChatsOpen ? "fa-chevron-up" : "fa-chevron-down"}" aria-hidden="true"></i></button>
                    <div class="lf-chats-section" data-folder-id="${f.id}" ${isChatsOpen ? "" : 'hidden'}>${charsHtml}</div>
                </section>
            </div></div>`;
    }).join("");
}
