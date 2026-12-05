import { getContext, isGenerating, showMoreChatMessages } from "../../core/stApi.js";
import { isModuleEnabled } from "../../core/settingsStore.js";
import { closeWindow } from "../../core/windowManager.js";
import { escapeHtml } from "../../shared/utils.js";
import { openSimpleModal } from "../../shared/components/simpleModal.js";
import { deleteImage, getImageSize, listImageFolders, listImages } from "./api.js";
import { galleryScope, getUsedInChatIndex, normalizeChatId } from "./usedInChatIndex.js";
import { imageReferences, localImagePath } from "./usedInChatIndexCore.mjs";
import { isFavorite, toggleFavorite } from "./favorites.js";

const sessions = new WeakMap();
const currentChatId = (context = getContext()) => normalizeChatId(context?.getCurrentChatId?.() ?? context?.chatId);
const fileDate = (name) => Number(name.match(/\d{10,}/)?.[0]) || 0;
const attr = escapeHtml;

function swipeLabel(ref) {
    if (ref.swipeId === null) return "свайп не определён";
    return `свайп #${ref.swipeId + 1}${ref.active === true ? " (активный)" : ref.active === false ? " (неактивный)" : ""}`;
}

async function navigateToChatRef(ref, scope) {
    let context = getContext();
    if (galleryScope(context)?.key !== scope.key || isGenerating()) throw new Error("Откройте нужного персонажа или группу и дождитесь окончания генерации.");
    if (currentChatId(context) !== ref.chatFileName) {
        if (scope.groupId && typeof context.openGroupChat === "function") await context.openGroupChat(scope.groupId, ref.chatFileName);
        else if (!scope.groupId && typeof context.openCharacterChat === "function") await context.openCharacterChat(ref.chatFileName);
        else throw new Error("Эта версия SillyTavern не поддерживает открытие архивного чата из расширения.");
    }
    context = getContext();
    if (galleryScope(context)?.key !== scope.key || currentChatId(context) !== ref.chatFileName) throw new Error("Не удалось открыть нужный чат.");
    const findMessage = () => document.querySelector(`#chat .mes[mesid="${ref.messageIndex}"], #chat [data-message-id="${ref.messageIndex}"]`);
    if (!findMessage()) {
        const first = Number(document.querySelector("#chat .mes[mesid]")?.getAttribute("mesid"));
        if (first > ref.messageIndex) await showMoreChatMessages(first - ref.messageIndex);
        if (!findMessage() && first > ref.messageIndex) {
            let previous = first;
            while (!findMessage() && currentChatId() === ref.chatFileName) {
                const more = document.querySelector("#show_more_messages");
                if (!more) break;
                more.click();
                await new Promise((resolve) => setTimeout(resolve, 200));
                const next = Number(document.querySelector("#chat .mes[mesid]")?.getAttribute("mesid"));
                if (!(next < previous)) break;
                previous = next;
            }
        }
    }
    if (currentChatId() !== ref.chatFileName) throw new Error("Чат изменился во время перехода.");
    const element = findMessage();
    if (!element) throw new Error(`Чат открыт, но сообщение #${ref.messageIndex + 1} недоступно (${swipeLabel(ref)}).`);
    const message = context.chat?.[ref.messageIndex];
    if (Number.isInteger(ref.swipeId) && message?.swipes?.[ref.swipeId] != null && message.swipe_id !== ref.swipeId && typeof context.swipe?.to === "function") {
        try {
            await context.swipe.to(null, ref.swipeId < message.swipe_id ? "left" : "right", {
                message, forceMesId: ref.messageIndex, forceSwipeId: ref.swipeId,
            });
        } catch (error) { console.warn("[ST-Inkwell Gallery] Swipe navigation", error); }
    }
    closeWindow();
    (findMessage() ?? element).scrollIntoView({ block: "center", behavior: "smooth" });
    if (Number.isInteger(ref.swipeId) && (message?.swipes?.length || ref.swipeId > 0) && message?.swipe_id !== ref.swipeId) {
        toastr.info(`Открыто сообщение #${ref.messageIndex + 1}. Нужный вариант — свайп #${ref.swipeId + 1}.`, "Галерея");
    }
}

export function mount(container) {
    const $root = $(container);
    $root.html(`<div class="ig-panel">
        <nav class="ig-views" aria-label="Разделы галереи">
            <button class="menu_button ig-view active" type="button" data-view="browse" aria-controls="ig-grid" aria-pressed="true">Обзор</button>
            <button class="menu_button ig-view" type="button" data-view="favorites" aria-controls="ig-grid" aria-pressed="false">Избранное</button>
        </nav>
        <div class="ig-toolbar">
            <select id="ig-mode" aria-label="Режим галереи"><option value="chat">По истории чатов</option><option value="folder">По папкам</option></select>
            <select id="ig-chat" aria-label="Чат"></select>
            <select id="ig-folder" aria-label="Папка изображений" hidden></select>
            <input id="ig-search" type="search" placeholder="Поиск по имени" aria-label="Поиск по имени">
            <select id="ig-sort" aria-label="Сортировка"><option value="date">По дате</option><option value="name">По имени</option><option value="size">По размеру</option></select>
            <button id="ig-rescan" class="menu_button" type="button">Пересканировать</button>
        </div>
        <div id="ig-status" class="ig-status" role="status"></div>
        <div class="ig-results"><div id="ig-grid" class="ig-grid"></div><aside id="ig-usage" aria-label="Где используется"></aside></div>
        <div class="ig-bulk-bar"><span id="ig-selection"></span><button id="ig-delete-selected" class="menu_button" type="button" disabled>Удалить выбранное</button></div>
        <dialog class="ig-usage-sheet" aria-label="Где используется">
            <form method="dialog" class="ig-sheet-actions"><button class="menu_button" type="submit">Закрыть</button></form>
            <div class="ig-usage-content"></div>
        </dialog>
    </div>`);

    const state = { view: "browse", mode: "chat", chat: "", folder: "", catalog: new Map(), sizes: new Map(), selected: new Set(), index: null, deleting: false };
    const active = () => container.isConnected && isModuleEnabled("gallery");
    const $find = (selector) => $root.find(selector);
    const status = (text) => $find("#ig-status").text(text);
    const references = (image) => imageReferences(state.index, image);
    const sheet = $find(".ig-usage-sheet")[0];

    function filteredImages() {
        const query = $find("#ig-search").val().toLowerCase();
        const sort = $find("#ig-sort").val();
        return [...state.catalog.values()].filter((image) => {
            if (!image.name.toLowerCase().includes(query)) return false;
            if (state.view === "favorites") return isFavorite(image.name);
            return state.mode === "folder" ? image.folders.has(state.folder) : references(image).exact.some((ref) => ref.chatFileName === state.chat);
        }).sort((a, b) => {
            if (sort === "date" && fileDate(a.name) !== fileDate(b.name)) return fileDate(b.name) - fileDate(a.name);
            if (sort === "size" && state.sizes.get(a.path) !== state.sizes.get(b.path)) return (state.sizes.get(b.path) ?? 0) - (state.sizes.get(a.path) ?? 0);
            return a.name.localeCompare(b.name) || a.path.localeCompare(b.path);
        });
    }

    function renderUsage() {
        const $panel = $find("#ig-usage, .ig-usage-content");
        const image = state.catalog.get(state.focused);
        state.links = [];
        if (!image) {
            $panel.html("<h3>Где используется</h3><p>Выберите изображение в сетке.</p>");
            return;
        }
        const { exact, uncertain } = references(image);
        const grouped = new Map();
        for (const ref of exact) {
            if (!grouped.has(ref.chatFileName)) grouped.set(ref.chatFileName, []);
            grouped.get(ref.chatFileName).push(ref);
        }
        const sections = [...grouped].map(([chat, refs]) => `<section class="ig-ref-group"><strong>${attr(chat)}</strong>${refs.map((ref) => {
            const index = state.links.push(ref) - 1;
            return `<button class="menu_button ig-ref" type="button" data-ref="${index}"><span>Сообщение #${ref.messageIndex + 1}</span><small>${swipeLabel(ref)}</small></button>`;
        }).join("")}</section>`).join("");
        let info = "";
        if (state.indexStatus !== "ready") info = "Индекс истории пока недоступен. Использование не проверено.";
        else if (!exact.length && !uncertain.length) info = "В просмотренной истории совпадений по пути нет.";
        if (uncertain.length) info += ` Есть ссылки с тем же именем без подтверждённого пути (${uncertain.length}).`;
        $panel.html(`<h3>Где используется</h3><p>${attr(image.name)}</p><button class="ig-full-size menu_button" type="button">Открыть в полном размере</button>${info ? `<p class="stt-muted">${info}</p>` : ""}${sections}`);
    }

    function render() {
        const images = filteredImages();
        if (!images.some((image) => image.path === state.focused)) state.focused = null;
        const browsing = state.view === "browse";
        $find("#ig-mode").prop("hidden", !browsing);
        $find("#ig-chat").prop("hidden", !browsing || state.mode !== "chat");
        $find("#ig-folder").prop("hidden", !browsing || state.mode !== "folder");
        $find("#ig-grid").html(images.map((image) => {
            const favorite = isFavorite(image.name);
            const { exact } = references(image);
            const onlyInactive = exact.every((ref) => ref.active === false);
            const usageBadge = onlyInactive ? "В других свайпах" : "В сообщении";
            return `<article class="ig-card${state.focused === image.path ? " ig-card--focused" : ""}">
                <label class="ig-card-select"><input class="ig-select" type="checkbox" data-path="${attr(image.path)}" ${state.selected.has(image.path) ? "checked" : ""}><span class="visually-hidden">Отметить ${attr(image.name)} для удаления</span></label>
                <button class="ig-preview" type="button" data-path="${attr(image.path)}" aria-pressed="${state.focused === image.path}"><img src="${attr(image.path)}" loading="lazy" alt="${attr(image.name)}">${exact.length ? `<span class="ig-usage-count${onlyInactive ? "" : " ig-usage-count--active"}">${usageBadge}: ${exact.length}</span>` : ""}</button>
                <div class="ig-badges"><button class="ig-favorite${favorite ? " is-active" : ""}" type="button" data-name="${attr(image.name)}" aria-label="${favorite ? "Убрать из избранного" : "Добавить в избранное"}" aria-pressed="${favorite}"><i class="fa-${favorite ? "solid" : "regular"} fa-star" aria-hidden="true"></i></button></div>
                <span class="ig-file-name" title="${attr(image.path)}">${attr(image.name)}</span>
                ${exact.length ? `<small class="ig-usage-count">В истории: ${exact.length}</small>` : ""}
            </article>`;
        }).join(""));
        $find("#ig-selection").text(`Выбрано ${state.selected.size}`);
        $find("#ig-delete-selected").prop("disabled", !state.selected.size || state.deleting);
        renderUsage();
        const unresolved = browsing && state.mode === "chat" && state.index && [...state.index.entries()].filter(([, refs]) => refs.some((ref) => ref.chatFileName === state.chat && (!ref.path || !state.catalog.has(ref.path)))).length;
        const count = !browsing && !images.length && !state.catalogStatus
            ? ($find("#ig-search").val() ? "В избранном ничего не найдено." : "Избранное пусто. Нажмите звёздочку на фото в обзоре.")
            : `Изображений: ${images.length}`;
        status([state.catalogStatus, state.indexMessage, count, unresolved ? `Не сопоставлено имён в чате: ${unresolved}.` : "", state.actionMessage].filter(Boolean).join(" · "));
        return images;
    }

    async function loadSizes(images) {
        if ($find("#ig-sort").val() !== "size") return;
        const catalog = state.catalog;
        const pending = images.filter(({ path }) => !state.sizes.has(path));
        for (let i = 0; i < pending.length && active() && catalog === state.catalog; i += 8) {
            await Promise.all(pending.slice(i, i + 8).map(async ({ path }) => {
                const bytes = await getImageSize(path);
                if (catalog === state.catalog) state.sizes.set(path, bytes);
            }));
        }
        if (pending.length && active() && catalog === state.catalog && $find("#ig-sort").val() === "size") render();
    }

    async function refresh(forceRebuild = false, keepActionMessage = false) {
        state.controller?.abort();
        const controller = state.controller = new AbortController();
        const valid = () => active() && !controller.signal.aborted;
        const context = getContext();
        const scope = state.scope = galleryScope(context);
        state.currentChat = currentChatId(context);
        state.index = null;
        state.indexStatus = "loading";
        state.indexMessage = "Проверка истории чатов…";
        state.catalogStatus = "Загрузка изображений…";
        if (!keepActionMessage) state.actionMessage = "";
        state.selected.clear();
        state.catalog = new Map();
        state.sizes.clear();
        $find("#ig-chat, #ig-folder").empty();
        render();
        const catalog = (async () => {
            try {
                const folders = (await listImageFolders()).map((folder) => typeof folder === "string" ? folder : folder.path ?? folder.name).filter(Boolean);
                if (!valid()) return;
                const folderResults = await Promise.allSettled(folders.map((folder) => listImages(folder)));
                if (!valid()) return;
                for (const [i, result] of folderResults.entries()) {
                    if (result.status !== "fulfilled") continue;
                    for (const image of result.value) {
                        const path = localImagePath(image.path);
                        if (!path) continue;
                        if (!state.catalog.has(path)) state.catalog.set(path, { ...image, path, folders: new Set() });
                        state.catalog.get(path).folders.add(folders[i]);
                    }
                }
                $find("#ig-folder").append(folders.map((folder) => $("<option>").val(folder).text(folder)[0]));
                if (!folders.includes(state.folder)) state.folder = folders[0] ?? "";
                $find("#ig-folder").val(state.folder);
                state.catalogStatus = folderResults.some((result) => result.status === "rejected") ? "Не удалось загрузить часть папок" : "";
            } catch (error) { if (valid()) state.catalogStatus = `Не удалось загрузить папки: ${error.message}`; }
            if (valid()) loadSizes(render());
        })();
        const history = (async () => {
            try {
                if (!scope) throw new Error("Выберите персонажа или группу для поиска по истории.");
                const result = await getUsedInChatIndex(scope, { forceRebuild, signal: controller.signal });
                if (!valid()) return;
                state.index = result.index;
                state.indexStatus = "ready";
                state.indexMessage = `История: ${scope.groupId ? "текущая группа" : "текущий персонаж"}`;
                if (!result.chats.includes(state.chat)) state.chat = result.currentId || result.chats[0] || "";
                $find("#ig-chat").append(result.chats.map((chat) => $("<option>").val(chat).text(chat)[0])).val(state.chat);
            } catch (error) {
                if (!valid()) return;
                state.indexStatus = "error";
                state.indexMessage = scope ? `Не удалось проверить историю: ${error.message}` : error.message;
            }
            if (valid()) loadSizes(render());
        })();
        await Promise.all([catalog, history]);
    }

    function openViewer() {
        const images = filteredImages();
        let position = images.findIndex((image) => image.path === state.focused);
        if (position < 0) return;
        openSimpleModal({ id: "ig-viewer", moduleId: "gallery",
            headerHtml: `<button class="stt-icon-btn" type="button" aria-label="Закрыть">✕</button><span id="ig-viewer-title"></span>`,
            bodyHtml: `<button id="ig-viewer-prev" class="ig-viewer-nav" type="button" aria-label="Предыдущее">‹</button><div id="ig-viewer-content"></div><button id="ig-viewer-next" class="ig-viewer-nav" type="button" aria-label="Следующее">›</button>`,
            onOpen(viewer) {
                function draw() {
                    const image = images[position];
                    viewer.find("#ig-viewer-title").text(image.name);
                    viewer.find("#ig-viewer-content").html(`<a href="${attr(image.path)}" target="_blank" rel="noopener" title="Открыть оригинал"><img src="${attr(image.path)}" alt="${attr(image.name)}"></a>`);
                }
                viewer.find(".stt-icon-btn").on("click", () => viewer.remove());
                viewer.find("#ig-viewer-prev, #ig-viewer-next").on("click", function () {
                    position = (position + (this.id.endsWith("prev") ? -1 : 1) + images.length) % images.length;
                    draw();
                });
                draw();
            },
        });
    }

    function confirmDeletion() {
        const selected = [...state.selected].map((path) => state.catalog.get(path)).filter(Boolean);
        if (!selected.length || state.deleting) return;
        const scan = state.controller;
        const protectionReasons = (image) => {
            const { exact, uncertain } = references(image);
            return [isFavorite(image.name) && "в избранном", exact.length && "найдено в чатах", uncertain.length && "возможное совпадение по имени", state.indexStatus !== "ready" && "индекс истории недоступен"].filter(Boolean);
        };
        const reasons = selected.map(protectionReasons);
        const review = selected.map((image, index) => reasons[index].length ? `<label class="ig-delete-protected"><input type="checkbox" data-approve="${index}"> ${attr(image.path)} — ${reasons[index].join(", ")}. Удалить этот файл.</label>` : "").join("");
        openSimpleModal({ id: "ig-delete-confirm", moduleId: "gallery",
            headerHtml: '<span>Подтверждение удаления</span><button class="stt-icon-btn" type="button">✕</button>',
            bodyHtml: `<p>Файлов без дополнительных отметок: ${reasons.filter((items) => !items.length).length}. Удаление необратимо.</p>${review}`,
            footerHtml: '<button id="ig-delete-apply" class="menu_button" type="button">Удалить подтверждённые</button>',
            onOpen(modal) {
                modal.find(".stt-icon-btn").on("click", () => modal.remove());
                modal.find("#ig-delete-apply").on("click", async () => {
                    if (!active() || state.deleting) return;
                    if (scan !== state.controller || selected.some((image, i) => protectionReasons(image).join() !== reasons[i].join())) {
                        modal.remove();
                        state.actionMessage = "Данные изменились. Подтвердите удаление заново.";
                        render();
                        return;
                    }
                    const approved = new Set(modal.find("[data-approve]:checked").get().map((input) => Number(input.dataset.approve)));
                    state.deleting = true;
                    modal.remove();
                    render();
                    let removed = 0;
                    const errors = [];
                    for (const [index, image] of selected.entries()) {
                        if (!active() || scan !== state.controller) break;
                        if (reasons[index].length && !approved.has(index)) continue;
                        try { await deleteImage(image.path); removed++; }
                        catch (error) { errors.push(`${image.name}: ${error.message}`); }
                    }
                    state.deleting = false;
                    state.actionMessage = `Удалено: ${removed}${errors.length ? `. Не удалось: ${errors.join("; ")}` : ""}`;
                    if (active()) await refresh(false, true);
                });
            },
        });
    }

    $root.on("change", "#ig-mode, #ig-chat, #ig-folder", function () {
        state[this.id.slice(3)] = this.value;
        state.selected.clear();
        loadSizes(render());
    });
    $root.on("click", ".ig-view", function () {
        if (state.view === this.dataset.view) return;
        state.view = this.dataset.view;
        state.selected.clear();
        state.focused = null;
        $find("#ig-search").val("");
        $find("#ig-grid")[0].scrollTop = 0;
        $find(".ig-view").attr("aria-pressed", "false").removeClass("active");
        $(this).attr("aria-pressed", "true").addClass("active");
        loadSizes(render());
    });
    $root.on("input change", "#ig-search, #ig-sort", () => {
        state.selected.clear();
        loadSizes(render());
    });
    $root.on("change", ".ig-select", function () {
        if (this.checked) state.selected.add(this.dataset.path);
        else state.selected.delete(this.dataset.path);
        $find("#ig-selection").text(`Выбрано ${state.selected.size}`);
        $find("#ig-delete-selected").prop("disabled", !state.selected.size || state.deleting);
    });
    $root.on("click", ".ig-favorite", function () { toggleFavorite(this.dataset.name); render(); });
    $root.on("click", ".ig-preview", function () {
        state.focused = this.dataset.path;
        $find(".ig-preview").attr("aria-pressed", "false").closest(".ig-card").removeClass("ig-card--focused");
        $(this).attr("aria-pressed", "true").closest(".ig-card").addClass("ig-card--focused");
        renderUsage();
        const panel = $find("#ig-usage")[0];
        panel.scrollTop = 0;
        if (!panel.getClientRects().length && !sheet.open) {
            sheet.showModal();
            $find(".ig-usage-content")[0].scrollTop = 0;
        }
    });
    $root.on("click", ".ig-ref", async function () {
        const ref = state.links[Number(this.dataset.ref)];
        if (!ref || state.navigating) return;
        state.navigating = true;
        try {
            await navigateToChatRef(ref, state.scope);
            if (sheet.open) sheet.close();
            if (active()) await refresh();
        }
        catch (error) { toastr.warning(error.message, "Галерея"); }
        finally { state.navigating = false; }
    });
    $root.on("click", ".ig-full-size", () => {
        if (sheet.open) sheet.close();
        openViewer();
    });
    $root.on("click", "#ig-delete-selected", confirmDeletion);
    $root.on("click", "#ig-rescan", () => refresh(true));
    sessions.set(container, { state, refresh });
    refresh();
}

export function onShow(container) {
    const session = sessions.get(container);
    if (session && (session.state.scope?.key !== galleryScope()?.key || session.state.currentChat !== currentChatId())) session.refresh();
}

export function unmount(container) {
    sessions.get(container)?.state.controller?.abort();
    sessions.delete(container);
}
