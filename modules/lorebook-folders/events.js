import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { t } from "../../core/i18n.js";
import { escapeHtml } from "../../shared/utils.js";
import * as state from "./state.js";
import { renderFolderTree, openFolders, openBooksSections, openChatsSections, openCharChats } from "./render.js";

const folderIcons = [
    "fa-folder", "fa-folder-open", "fa-book", "fa-book-open", "fa-book-journal-whills",
    "fa-box-archive", "fa-star", "fa-bookmark", "fa-tag", "fa-tags",
    "fa-file", "fa-file-lines", "fa-clipboard", "fa-briefcase", "fa-layer-group",
    "fa-cubes", "fa-cube", "fa-database", "fa-server", "fa-hard-drive",
    "fa-network-wired", "fa-globe", "fa-map", "fa-compass", "fa-location-dot",
    "fa-thumbtack", "fa-flag", "fa-bell", "fa-bolt", "fa-fire",
    "fa-heart", "fa-user", "fa-users", "fa-id-badge", "fa-gem",
    "fa-crown", "fa-key", "fa-lock", "fa-shield", "fa-ghost"
];

export async function renderFolderPanel() {
    const settings = getSettings().lorebookFolders;
    const list = $("#lf-folder-list");
    if (list.length === 0) return; // вкладка сейчас не смонтирована

    if (settings.folders.length === 0) {
        list.html(`<div class="lf-empty">${t("folders.empty")}</div>`);
        return;
    }
    list.html(`<div class="lf-empty">${t("folders.loading")}</div>`);

    const allChats = await state.getAllCharacterChats();
    const chatId = state.getCurrentChatId();
    const bound = chatId ? settings.chatBindings[chatId] || [] : [];

    list.html(`<div class="lf-root-folders">${renderFolderTree(null, settings, allChats, bound)}</div>`);
    bindTreeEvents();
}

export function bindPanelControls() {
    $(document).off("click.lfcreate").on("click.lfcreate", "#lf-create-folder", handleCreateFolder);

    $(document).off("input.lfsearch").on("input.lfsearch", "#lf-search-input", function () {
        const term = $(this).val().toLowerCase();
        $(".lf-folder-item").each(function () {
            const name = $(this).find(".lf-folder-name").first().text().toLowerCase();
            const hasMatch = name.includes(term) ||
                $(this).find(".lf-book-name").filter(function () { return $(this).text().toLowerCase().includes(term); }).length > 0;
            $(this).toggle(hasMatch || !term);
        });
    });

    $(document).off("click.lfexport").on("click.lfexport", "#lf-export-btn", function () {
        const data = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(getSettings().lorebookFolders, null, 2));
        const link = document.createElement("a");
        link.href = data;
        link.download = "lorebook_folders.json";
        link.click();
        toastr.success(t("folders.backup_ok"), "Lorebook Folders");
    });

    $(document).off("click.lfimport").on("click.lfimport", "#lf-import-btn", function () {
        $("#lf-import-file").trigger("click");
    });

    $(document).off("change.lfimportfile").on("change.lfimportfile", "#lf-import-file", function (e) {
        const f = e.target.files[0];
        if (!f) return;
        const r = new FileReader();
        r.onload = (ev) => {
            try {
                const d = JSON.parse(ev.target.result);
                if (d.folders) {
                    Object.assign(getSettings().lorebookFolders, d);
                    saveSettings();
                    renderFolderPanel();
                    toastr.success(t("folders.import_ok"), "Lorebook Folders");
                } else {
                    toastr.error(t("folders.import_err_data"), "Lorebook Folders");
                }
            } catch (err) {
                toastr.error(t("folders.import_err_read"), "Lorebook Folders");
            }
        };
        r.readAsText(f);
        e.target.value = "";
    });
}

function handleCreateFolder() {
    const input = $(`<div class="lf-inline-input-wrapper lf-inline-input-wrapper--root"><input type="text" class="lf-inline-input" placeholder="${t("folders.placeholder_new_folder")}"><button class="lf-inline-confirm" type="button" aria-label="${t("common.close")}"><i class="fa-solid fa-check" aria-hidden="true"></i></button><button class="lf-inline-cancel" type="button" aria-label="${t("common.close")}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>`);
    $("#lf-folder-list").prepend(input);
    input.find("input").trigger("focus");
    input.find(".lf-inline-confirm").on("click", () => {
        const n = input.find("input").val().trim();
        if (n) {
            const s = getSettings().lorebookFolders;
            s.folders.push({ id: `f_${Date.now()}`, name: n, parentId: null });
            saveSettings();
            renderFolderPanel();
        }
    });
    input.find(".lf-inline-cancel").on("click", () => input.remove());
}

function bindTreeEvents() {
    const settings = getSettings().lorebookFolders;

    $(".lf-folder-header").off("click").on("click", function (e) {
        if ($(e.target).closest("button, .lf-inline-input-wrapper").length) return;
        const id = $(this).closest(".lf-folder-item").data("folder-id");
        toggleDisclosure($(this).siblings(".lf-folder-contents").first(), openFolders, id, $(this).find(".lf-folder-expand"));
    });

    $(".lf-folder-expand").off("click").on("click", function (e) {
        e.stopPropagation();
        const item = $(this).closest(".lf-folder-item");
        toggleDisclosure(item.children(".lf-folder-contents"), openFolders, item.data("folder-id"), $(this));
    });

    $(".lf-btn-bind").off("click").on("click", function (e) { e.stopPropagation(); state.toggleChatBinding($(this).data("folder-id")); });

    $(".lf-btn-color").off("click").on("click", function (e) { e.stopPropagation(); $(this).siblings(".lf-color-picker").trigger("click"); });
    $(".lf-color-picker").off("change").on("change", function () {
        const folder = settings.folders.find((f) => f.id === $(this).data("folder-id"));
        if (folder) { folder.color = $(this).val(); saveSettings(); renderFolderPanel(); }
    });

$(".lf-btn-icon").off("click").on("click", function (e) {
        e.stopPropagation();
        const folder = settings.folders.find((f) => f.id === $(this).data("folder-id"));
        if (!folder) return;

        // Удаляем окно выбора, если оно уже было открыто
        $("#lf-icon-picker-modal").remove();

        // Генерируем кнопки для каждой иконки из нашего большого списка
        const gridHtml = folderIcons.map(icon =>
            `<button class="menu_button lf-icon-choice" data-icon="${icon}" type="button" style="padding: 8px; font-size: 1.2em; display: grid; place-items: center;">
                <i class="fa-solid ${icon}" aria-hidden="true"></i>
            </button>`
        ).join("");

        // Собираем HTML модалки (используем уже готовые стили stt-simple-modal, чтобы она была в нашей теме)
        const modalHtml = `
            <div id="lf-icon-picker-modal" class="stt-simple-modal" data-module="folders" style="width: 340px; z-index: 10005;">
                <div class="stt-simple-header">
                    ${t("folders.folder_icon") || "Выберите значок"}
                    <button class="stt-icon-btn" id="lf-close-icon-picker" type="button">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="stt-simple-body" style="max-height: 280px; overflow-y: auto;">
                    <div class="lf-icon-grid" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)); gap: 8px;">
                        ${gridHtml}
                    </div>
                </div>
            </div>
        `;

        $("body").append(modalHtml);

        // Закрытие окна по крестику
        $("#lf-close-icon-picker").on("click", () => $("#lf-icon-picker-modal").remove());

        // Сохранение иконки при клике на неё
        $(".lf-icon-choice").on("click", function () {
            folder.icon = $(this).data("icon");
            saveSettings(); // Сохраняем новые данные папки
            renderFolderPanel(); // Перерисовываем интерфейс папок
            $("#lf-icon-picker-modal").remove(); // Убираем модалку
        });
    });

    $(".lf-btn-add-subfolder").off("click").on("click", function (e) {
        e.stopPropagation();
        const pid = $(this).data("folder-id");
        const item = $(this).closest(".lf-folder-item");
        const cont = item.children(".lf-folder-contents");
        if (cont.prop("hidden")) toggleDisclosure(cont, openFolders, pid, item.find(".lf-folder-expand"));
        const input = $(`<div class="lf-inline-input-wrapper"><input type="text" class="lf-inline-input" placeholder="${t("folders.placeholder_subfolder")}"><button class="lf-inline-confirm" type="button"><i class="fa-solid fa-check" aria-hidden="true"></i></button><button class="lf-inline-cancel" type="button"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button></div>`);
        cont.children(".lf-subfolders-list").prepend(input);
        input.find("input").trigger("focus");
        input.find(".lf-inline-confirm").on("click", () => {
            const n = input.find("input").val().trim();
            if (n) { settings.folders.push({ id: `f_${Date.now()}`, name: n, parentId: pid }); saveSettings(); renderFolderPanel(); }
        });
        input.find(".lf-inline-cancel").on("click", () => input.remove());
    });

    $(".lf-btn-add-book").off("click").on("click", function (e) {
        e.stopPropagation();
        const fid = $(this).data("folder-id");
        const item = $(this).closest(".lf-folder-item");
        const section = item.find(`.lf-books-section[data-folder-id="${fid}"]`);
        if (section.prop("hidden")) toggleDisclosure(section, openBooksSections, fid, item.find(".lf-books-toggle"));
    });

    $(".lf-btn-rename").off("click").on("click", function (e) {
        e.stopPropagation();
        const folder = settings.folders.find((f) => f.id === $(this).data("folder-id"));
        const span = $(this).closest(".lf-folder-item").children(".lf-folder-header").find(".lf-folder-name");
        span.hide();
        const input = $(`<div class="lf-inline-input-wrapper"><input type="text" class="lf-inline-input" value="${escapeHtml(folder.name)}"><button class="lf-inline-confirm" type="button"><i class="fa-solid fa-check" aria-hidden="true"></i></button></div>`);
        span.after(input);
        input.find("input").trigger("focus");
        input.find(".lf-inline-confirm").on("click", () => {
            const n = input.find("input").val().trim();
            if (n) { folder.name = n; saveSettings(); renderFolderPanel(); }
        });
    });

    $(".lf-btn-delete").off("click").on("click", function (e) {
        e.stopPropagation();
        if (confirm(t("folders.delete_confirm"))) {
            state.deleteFolderRecursive($(this).data("folder-id"), settings);
            saveSettings();
            renderFolderPanel();
        }
    });

    $(".lf-book-remove").off("click").on("click", function (e) {
        e.stopPropagation();
        const bookName = $(this).data("book-name");
        const folderId = $(this).data("folder-id");
        if (settings.assignments[bookName]) {
            settings.assignments[bookName] = settings.assignments[bookName].filter((fid) => fid !== folderId);
            if (settings.assignments[bookName].length === 0) delete settings.assignments[bookName];
            saveSettings();
            renderFolderPanel();
        }
    });

    $(".lf-book-add").off("click").on("click", function (e) {
        e.stopPropagation();
        const bookName = $(this).data("book-name");
        const folderId = $(this).data("folder-id");
        settings.assignments[bookName] = settings.assignments[bookName] || [];
        if (!settings.assignments[bookName].includes(folderId)) {
            settings.assignments[bookName].push(folderId);
            saveSettings();
            renderFolderPanel();
        }
    });

    $(".lf-books-toggle").off("click").on("click", function (e) {
        e.stopPropagation();
        const id = $(this).data("folder-id");
        toggleDisclosure($(this).siblings(".lf-books-section"), openBooksSections, id, $(this));
    });

    $(".lf-chats-toggle").off("click").on("click", function (e) {
        e.stopPropagation();
        const id = $(this).data("folder-id");
        toggleDisclosure($(this).siblings(".lf-chats-section"), openChatsSections, id, $(this));
    });

    $(".lf-char-header").off("click").on("click", function (e) {
        e.stopPropagation();
        const key = `${$(this).data("folder-id")}_${$(this).data("char")}`;
        toggleDisclosure($(this).siblings(".lf-char-chats"), openCharChats, key, $(this));
    });

    $(".lf-btn-chat-bind").off("click").on("click", function (e) {
        e.stopPropagation();
        const fid = $(this).data("folder-id");
        const cid = $(this).data("chat-id");
        settings.chatBindings[cid] = settings.chatBindings[cid] || [];
        const idx = settings.chatBindings[cid].indexOf(fid);
        if (idx === -1) settings.chatBindings[cid].push(fid); else settings.chatBindings[cid].splice(idx, 1);
        saveSettings();
        renderFolderPanel();
    });

    $(".lf-folder-item").off("dragstart dragover drop")
        .on("dragstart", function (e) {
            if ($(e.target).closest(".lf-book-item").length) return;
            e.stopPropagation();
            e.originalEvent.dataTransfer.setData("lf-folder-id", $(this).data("folder-id"));
        })
        .on("dragover", function (e) { e.preventDefault(); e.stopPropagation(); $(this).addClass("lf-drag-over"); })
        .on("dragleave", function () { $(this).removeClass("lf-drag-over"); })
        .on("drop", function (e) {
            e.preventDefault(); e.stopPropagation(); $(this).removeClass("lf-drag-over");
            const tid = $(this).data("folder-id");
            const fid = e.originalEvent.dataTransfer.getData("lf-folder-id");
            const bn = e.originalEvent.dataTransfer.getData("lf-book-name");
            if (bn) {
                settings.assignments[bn] = settings.assignments[bn] || [];
                if (!settings.assignments[bn].includes(tid)) { settings.assignments[bn].push(tid); saveSettings(); renderFolderPanel(); }
            } else if (fid && fid !== tid && !state.isDescendant(tid, fid, settings)) {
                const fidx = settings.folders.findIndex((f) => f.id === fid);
                const target = settings.folders.find((f) => f.id === tid);
                if (fidx < 0 || !target) return;
                const [m] = settings.folders.splice(fidx, 1);
                const tidx = settings.folders.indexOf(target);
                m.parentId = target.parentId;
                settings.folders.splice(tidx, 0, m);
                saveSettings();
                renderFolderPanel();
            }
        });

    $(".lf-book-item").off("dragstart").on("dragstart", function (e) {
        e.stopPropagation();
        e.originalEvent.dataTransfer.setData("lf-book-name", $(this).data("book-name"));
    });
}

function toggleDisclosure(section, openSet, key, control) {
    const willOpen = section.prop("hidden");
    section.prop("hidden", !willOpen);
    openSet[willOpen ? "add" : "delete"](key);
    control.attr("aria-expanded", willOpen);
    const icon = control.find(".fa-chevron-down, .fa-chevron-up, .fa-chevron-right");
    if (control.hasClass("lf-char-header")) {
        icon.toggleClass("fa-chevron-down", willOpen).toggleClass("fa-chevron-right", !willOpen).removeClass("fa-chevron-up");
    } else {
        icon.toggleClass("fa-chevron-up", willOpen).toggleClass("fa-chevron-down", !willOpen).removeClass("fa-chevron-right");
    }
}
