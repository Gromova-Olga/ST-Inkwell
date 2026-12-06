import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { downloadText, escapeHtml } from "../../shared/utils.js";

const FOLDER_COLORS = [null, "#e05555", "#e08c3a", "#d4c244", "#4caf6e", "#4aa8d8", "#5566dd", "#9c5cd4", "#d45c9c", "#888888"];
const FOLDER_ICONS = ["📁", "📂", "🗂️", "📚", "📖", "📝", "📌", "📎", "⭐", "❤️", "🔥", "💡", "🎯", "🎨", "🔒", "🗃️", "🧩", "🎭", "🌟", "💎"];
let initialized = false;
let activeFileId = null;
let dragNode = null;
let editorDirty = false;
let saveTimer = null;

function config() { return getSettings().advancedNotes; }
function save() { saveSettings(); }
function app() { return $("#an-app"); }
function widget() { return $("#an-fab"); }
function id() { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`; }

function findById(nodes, targetId) {
    for (const node of nodes) {
        if (node.id === targetId) return node;
        const found = node.children && findById(node.children, targetId);
        if (found) return found;
    }
    return null;
}

function parentOf(nodes, targetId) {
    for (let index = 0; index < nodes.length; index++) {
        if (nodes[index].id === targetId) return { nodes, index };
        const found = nodes[index].children && parentOf(nodes[index].children, targetId);
        if (found) return found;
    }
    return null;
}

function isDescendant(node, targetId) {
    return Boolean(node.children?.some((child) => child.id === targetId || isDescendant(child, targetId)));
}

function clamp(value, min, max) { return Math.max(min, Math.min(value, max)); }

function constrainGeometry() {
    const $app = app();
    const $fab = widget();
    if (!$app.length || !$fab.length || !$app.is(":visible") || window.innerWidth <= 600) return;
    const appWidth = Math.min($app.outerWidth(), window.innerWidth);
    const appHeight = Math.min($app.outerHeight(), window.innerHeight);
    $app.css({ width: appWidth, height: appHeight, left: clamp(parseInt($app.css("left")) || 0, 0, window.innerWidth - appWidth), top: clamp(parseInt($app.css("top")) || 0, 0, window.innerHeight - appHeight) });
    $fab.css({ left: clamp(parseInt($fab.css("left")) || 0, 0, window.innerWidth - $fab.outerWidth()), top: clamp(parseInt($fab.css("top")) || 0, 0, window.innerHeight - $fab.outerHeight()) });
}

function applyGeometry() {
    const settings = config();
    const left = Number.isFinite(settings.fab?.left) && settings.fab.left > 0 ? settings.fab.left : window.innerWidth - 80;
    const savedWindow = settings.window || {};
    const width = Number(savedWindow.width) >= 400 ? Number(savedWindow.width) : 700;
    const height = Number(savedWindow.height) >= 300 ? Number(savedWindow.height) : 500;
    app().css({ top: Number(savedWindow.top) || 80, left: Number(savedWindow.left) || 200, width, height });
    widget().css({ top: settings.fab?.top ?? 400, left, right: "auto", bottom: "auto" });
    app().find("#an-sidebar").css("width", `${settings.sidebarWidth}px`);
    applyOpacity(settings.windowOpacity ?? 100);
    constrainGeometry();
}

function saveGeometry() {
    constrainGeometry();
    const $app = app();
    config().window = { top: parseInt($app.css("top")) || 80, left: parseInt($app.css("left")) || 200, width: $app.outerWidth() || 700, height: $app.outerHeight() || 500 };
    save();
}

function applyOpacity(value) {
    const opacity = Number(value) / 100;
    app().css("background", `rgba(26, 26, 46, ${opacity})`);
    app().find("#an-titlebar").css("background", `rgba(255,255,255,${opacity * .05})`);
    app().find("#an-toolbar").css("background", `rgba(255,255,255,${opacity * .03})`);
}

function createNode(type, parentId = null) {
    const name = prompt("Название " + (type === "folder" ? "папки:" : "файла:"), type === "folder" ? "Новая папка" : "Новый файл");
    if (!name) return;
    const node = type === "folder" ? { id: id(), type, name, expanded: true, children: [], color: null, icon: "📁" } : { id: id(), type, name, content: "" };
    const parent = parentId && findById(config().tree, parentId);
    (parent?.children || config().tree).push(node);
    save(); renderTree();
}

function renameNode(nodeId) {
    const node = findById(config().tree, nodeId);
    const name = node && prompt("Новое название:", node.name);
    if (!name || name === node.name) return;
    node.name = name;
    save(); renderTree();
    if (nodeId === activeFileId) app().find("#an-filename").text(`📄 ${name}`);
}

function deleteNode(nodeId) {
    const node = findById(config().tree, nodeId);
    if (!node || !confirm(`Удалить ${node.type === "folder" ? `папку «${node.name}» и всё содержимое` : `файл «${node.name}»`}?`)) return;
    if (nodeId === activeFileId || isDescendant(node, activeFileId)) showPlaceholder();
    const parent = parentOf(config().tree, nodeId);
    parent.nodes.splice(parent.index, 1);
    save(); renderTree();
}

function showPlaceholder() {
    clearTimeout(saveTimer);
    saveTimer = null;
    editorDirty = false;
    activeFileId = null;
    config().activeFileId = null;
    app().find("#an-editor-area").hide();
    app().find("#an-placeholder").show();
    app().find("#an-toolbar").css("visibility", "hidden");
    updateSaveStatus();
}

function openFile(nodeId) {
    if (activeFileId) saveEditor();
    const node = findById(config().tree, nodeId);
    if (!node || node.type !== "file") return;
    activeFileId = nodeId;
    config().activeFileId = nodeId;
    app().find("#an-placeholder").hide();
    app().find("#an-editor-area").css("display", "flex");
    app().find("#an-toolbar").css("visibility", "visible");
    app().find("#an-filename").text(`📄 ${node.name}`);
    if (window.innerWidth <= 600 && !app().find("#an-sidebar").hasClass("an-sidebar-hidden")) toggleSidebar();
    app().find("#an-editor").html(node.content || "").scrollTop(0).focus();
    save(); renderTree();
}

function saveEditor() {
    const node = activeFileId && findById(config().tree, activeFileId);
    if (node) node.content = app().find("#an-editor").html();
    editorDirty = false;
    clearTimeout(saveTimer);
    saveTimer = null;
    save();
    updateSaveStatus();
}

function scheduleEditorSave() {
    editorDirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveEditor, 500);
    updateSaveStatus();
}

function updateSaveStatus() {
    app().find("#an-save-status").text(editorDirty ? "Сохранение..." : "Сохранено");
}

function renderTree() {
    const $tree = app().find("#an-tree").empty();
    const query = String(app().find("#an-search").val() || "").trim().toLowerCase();
    if (!config().tree.length) return $tree.html('<div class="an-empty">Нажмите 📁+ для папки или 📄+ для файла</div>');
    const renderNodes = (nodes, depth) => nodes.forEach((node) => {
        if (!hasMatchingDescendant(node, query)) return;
        if (node.type === "folder") {
            const color = node.color ? `color:${escapeHtml(node.color)}` : "";
            const $folder = $(`<div class="an-folder" data-id="${escapeHtml(node.id)}" draggable="true"><div class="an-folder-row" style="padding-left:${depth * 14 + 6}px"><span class="an-arrow">${node.expanded ? "▼" : "▶"}</span><span style="${color}">${escapeHtml(node.icon || "📁")}</span><span class="an-name" style="${color}">${escapeHtml(node.name)}</span><span class="an-actions"><button data-action="style">🎨</button><button data-action="file">📄+</button><button data-action="folder">📁+</button><button data-action="rename">✏️</button><button data-action="delete">🗑️</button></span></div></div>`);
            $tree.append($folder);
            if (node.expanded || query) renderNodes(node.children || [], depth + 1);
        } else {
            $tree.append(`<div class="an-file ${node.id === activeFileId ? "an-active" : ""}" data-id="${escapeHtml(node.id)}" draggable="true" style="padding-left:${depth * 14 + 24}px"><span>📄</span><span class="an-name">${escapeHtml(node.name)}</span><span class="an-actions"><button data-action="rename">✏️</button><button data-action="delete">🗑️</button></span></div>`);
        }
    });
    renderNodes(config().tree, 0);
}

function openStylePicker(nodeId, anchor) {
    const $picker = app().find("#an-style-picker").data("nodeId", nodeId).empty();
    $picker.append('<div>Цвет папки</div>');
    FOLDER_COLORS.forEach((color) => $picker.append(`<button class="an-swatch" data-color="${color || ""}" style="background:${color || "transparent"}">${color ? "" : "✕"}</button>`));
    $picker.append('<div>Иконка папки</div>');
    FOLDER_ICONS.forEach((icon) => $picker.append(`<button class="an-swatch" data-icon="${icon}">${icon}</button>`));
    const rect = anchor.getBoundingClientRect();
    $picker.css({ top: rect.bottom + 4, left: Math.min(rect.left, window.innerWidth - 220) }).show();
}

function exportCurrentFile() {
    const node = activeFileId && findById(config().tree, activeFileId);
    if (!node) return;
    saveEditor();
    downloadText(`${node.name}.txt`, app().find("#an-editor")[0].innerText);
    toastr.success(`Файл «${node.name}.txt» сохранён`, "Advanced Notes");
}

function toggleSidebar() {
    const $sidebar = app().find("#an-sidebar");
    const hidden = !$sidebar.data("hidden");
    $sidebar.data("hidden", hidden).toggleClass("an-sidebar-hidden", hidden);
    app().find("#an-toggle-sidebar").text(hidden ? "▶" : "◀");
}

function bindDrag($element, $handle, onEnd, toggleOnClick = false) {
    let dragging = false, moved = false, startX, startY, left, top, pointerId;
    $handle.on("pointerdown", (event) => {
        if (!toggleOnClick && $(event.target).closest("button, input, select, #an-editor, #an-sidebar").length) return;
        dragging = true; moved = false; pointerId = event.pointerId;
        startX = event.clientX; startY = event.clientY;
        left = parseInt($element.css("left")) || 0; top = parseInt($element.css("top")) || 0;
        $handle[0].setPointerCapture?.(pointerId);
        event.preventDefault();
    });
    $handle.on("pointermove", (event) => {
        if (!dragging || event.pointerId !== pointerId) return;
        const dx = event.clientX - startX; const dy = event.clientY - startY;
        if (!moved && Math.abs(dx) < 5 && Math.abs(dy) < 5) return;
        moved = true;
        const width = $element.outerWidth(); const height = $element.outerHeight();
        $element.css({ left: clamp(left + dx, 0, window.innerWidth - width), top: clamp(top + dy, 0, window.innerHeight - height) });
        event.preventDefault();
    });
    $handle.on("pointerup pointercancel", (event) => {
        if (!dragging || event.pointerId !== pointerId) return;
        dragging = false;
        $handle[0].releasePointerCapture?.(pointerId);
        if (moved) onEnd(); else if (toggleOnClick) toggleApp();
    });
}

function toggleApp(show) {
    const $app = app();
    const visible = show === undefined ? !$app.is(":visible") : show;
    if (!visible && editorDirty && !confirm("Изменения ещё сохраняются. Закрыть блокнот и сохранить их сейчас?")) return;
    if (!visible) { saveEditor(); saveGeometry(); }
    $app.toggle(visible);
    if (visible) {
        $app.css("display", "flex");
        constrainGeometry();
    }
}

export function centerWindow() {
    const $app = app();
    $app.css({ left: Math.max(0, (window.innerWidth - $app.outerWidth()) / 2), top: Math.max(0, (window.innerHeight - $app.outerHeight()) / 2) });
    saveGeometry();
}

export function resetPosition() {
    const settings = config();
    settings.window = { top: 80, left: 200, width: 700, height: 500 };
    settings.fab = { top: Math.max(20, window.innerHeight - 120), left: Math.max(20, window.innerWidth - 80) };
    settings.sidebarWidth = 200;
    save(); applyGeometry();
}

function textContent(html) {
    const element = document.createElement("div");
    element.innerHTML = html || "";
    return element.textContent || "";
}

function fileMatches(node, query) {
    return !query || node.name.toLowerCase().includes(query) || textContent(node.content).toLowerCase().includes(query);
}

function hasMatchingDescendant(node, query) {
    return !query || (node.type === "file" ? fileMatches(node, query) : node.name.toLowerCase().includes(query) || node.children?.some((child) => hasMatchingDescendant(child, query)));
}

function exportNotes() {
    saveEditor();
    downloadText("advanced-notes-backup.json", JSON.stringify({ version: 1, tree: config().tree }, null, 2), "application/json;charset=utf-8");
}

function validTree(nodes) {
    if (!Array.isArray(nodes)) return false;
    return nodes.every((node) => node && typeof node.id === "string" && typeof node.name === "string" && (node.type === "file" ? typeof node.content === "string" : node.type === "folder" && validTree(node.children || [])));
}

function importNotes(file) {
    if (!file) return;
    const notesWindow = app()[0];
    const reader = new FileReader();
    reader.onload = () => {
        if (!notesWindow?.isConnected) return;
        try {
            const backup = JSON.parse(reader.result);
            if (!validTree(backup.tree)) throw new Error("неверная структура дерева");
            if (!confirm("Заменить текущее дерево заметок данными из резервной копии?")) return;
            config().tree = backup.tree;
            showPlaceholder(); save(); renderTree();
            toastr.success("Резервная копия заметок импортирована.", "Advanced Notes");
        } catch (error) { toastr.error(`Не удалось импортировать резервную копию: ${error.message}`, "Advanced Notes"); }
    };
    reader.readAsText(file);
}

function selectionRange() {
    const selection = window.getSelection();
    if (!selection?.rangeCount || !app().find("#an-editor")[0].contains(selection.anchorNode)) return null;
    return selection.getRangeAt(0);
}

function applyInlineFormat(tagName, styles = {}) {
    const range = selectionRange();
    if (!range || range.collapsed) return;
    const element = document.createElement(tagName);
    Object.assign(element.style, styles);
    try { range.surroundContents(element); } catch { const fragment = range.extractContents(); element.append(fragment); range.insertNode(element); }
    window.getSelection().removeAllRanges();
    scheduleEditorSave();
}

function insertList(ordered) {
    const range = selectionRange();
    if (!range) return;
    const list = document.createElement(ordered ? "ol" : "ul");
    const item = document.createElement("li");
    item.append(range.extractContents());
    if (!item.textContent) item.append(document.createTextNode(" "));
    list.append(item); range.insertNode(list); scheduleEditorSave();
}

function insertPlainText(text) {
    const range = selectionRange();
    if (!range) return;
    range.deleteContents(); range.insertNode(document.createTextNode(text));
    range.collapse(false); const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    scheduleEditorSave();
}

function bindWidgetEvents() {
    const $app = app();
    $app.on("click", "#an-close", () => toggleApp(false));
    $app.on("click", "#an-toggle-sidebar", toggleSidebar);
    $app.on("click", "#an-new-folder", () => createNode("folder"));
    $app.on("click", "#an-new-file", () => createNode("file"));
    $app.on("click", ".an-folder-row", function (event) { if (!$(event.target).closest("button").length) { const node = findById(config().tree, $(this).parent().data("id")); node.expanded = !node.expanded; save(); renderTree(); } });
    $app.on("click", ".an-file", function (event) { if (!$(event.target).closest("button").length) openFile($(this).data("id")); });
    $app.on("click", ".an-actions button", function (event) {
        event.stopPropagation(); const nodeId = $(this).closest(".an-folder, .an-file").data("id");
        const action = $(this).data("action");
        if (action === "style") openStylePicker(nodeId, this); else if (action === "file") createNode("file", nodeId); else if (action === "folder") createNode("folder", nodeId); else if (action === "rename") renameNode(nodeId); else deleteNode(nodeId);
    });
    $app.on("click", ".an-swatch", function () { const node = findById(config().tree, $app.find("#an-style-picker").data("nodeId")); if ($(this).data("icon")) node.icon = $(this).data("icon"); else node.color = $(this).data("color") || null; save(); $app.find("#an-style-picker").hide(); renderTree(); });
    $app.on("click", "#an-export", exportCurrentFile);
    $app.on("input", "#an-editor", scheduleEditorSave);
    $app.on("paste", "#an-editor", (event) => { event.preventDefault(); insertPlainText((event.originalEvent || event).clipboardData.getData("text/plain")); });
    $app.on("mousedown", ".an-command", (event) => event.preventDefault());
    $app.on("click", ".an-command", function () {
        const command = $(this).data("command");
        const formats = { bold: ["strong"], italic: ["em"], underline: ["span", { textDecoration: "underline" }], strikeThrough: ["span", { textDecoration: "line-through" }] };
        if (formats[command]) applyInlineFormat(...formats[command]);
        else insertList(command === "insertOrderedList");
    });
    $app.on("mousedown", "#an-clear-background", (event) => event.preventDefault());
    $app.on("input", "#an-text-color", function () { applyInlineFormat("span", { color: this.value }); });
    $app.on("input", "#an-background-color", function () { applyInlineFormat("span", { backgroundColor: this.value }); });
    $app.on("click", "#an-clear-background", () => applyInlineFormat("span", { backgroundColor: "transparent" }));
    $app.on("change", "#an-font-size", function () { applyInlineFormat("span", { fontSize: ["10px", "12px", "14px", "18px", "24px"][Number(this.value) - 1] }); });
    $app.on("input", "#an-opacity", function () { config().windowOpacity = Number(this.value); applyOpacity(this.value); save(); });
    $app.on("input", "#an-search", renderTree);
    $app.on("click", "#an-backup-export", exportNotes);
    $app.on("change", "#an-backup-import", function () { importNotes(this.files[0]); this.value = ""; });
    $app.on("dragstart", ".an-folder, .an-file", function (event) { dragNode = findById(config().tree, $(this).data("id")); event.originalEvent.dataTransfer.setData("text/plain", dragNode.id); });
    $app.on("dragover", "#an-tree", (event) => event.preventDefault());
    $app.on("drop", "#an-tree", function (event) {
        event.preventDefault(); if (!dragNode) return;
        const targetId = $(event.target).closest(".an-folder, .an-file").data("id"); const target = targetId && findById(config().tree, targetId);
        if (target && (target.id === dragNode.id || isDescendant(dragNode, target.id))) { dragNode = null; return; }
        const source = parentOf(config().tree, dragNode.id); source.nodes.splice(source.index, 1);
        if (!target) config().tree.push(dragNode);
        else if (target.type === "folder") { target.children ||= []; target.children.unshift(dragNode); target.expanded = true; }
        else { const destination = parentOf(config().tree, target.id); destination.nodes.splice(destination.index + 1, 0, dragNode); }
        dragNode = null; save(); renderTree();
    });
    $app.find("#an-divider").on("mousedown", (event) => {
        const startX = event.clientX; const startWidth = $app.find("#an-sidebar").width();
        $(document).one("mouseup", () => save()).on("mousemove.an-sidebar-resize", (move) => { config().sidebarWidth = Math.max(120, Math.min(350, startWidth + move.clientX - startX)); $app.find("#an-sidebar").css("width", config().sidebarWidth); }).one("mouseup", () => $(document).off("mousemove.an-sidebar-resize"));
    });
}

let resizeObserver;

export function initBackground() {
    if (initialized) return;
    initialized = true;
    $("body").append(`<button id="an-fab" type="button" title="Advanced Notes">✒️</button><section id="an-app" aria-label="Advanced Notes"><header id="an-titlebar"><strong>📝 ST-Advanced-Notes</strong><span><button id="an-toggle-sidebar" type="button">◀</button><button id="an-close" type="button">✕</button></span></header><div id="an-main"><aside id="an-sidebar"><div id="an-sidebar-toolbar"><button id="an-new-folder" type="button">📁+</button><button id="an-new-file" type="button">📄+</button></div><input id="an-search" type="search" placeholder="Поиск по заметкам" aria-label="Поиск по заметкам"><div id="an-tree"></div></aside><div id="an-divider"></div><section id="an-editor-panel"><div id="an-toolbar"><button class="an-command" data-command="bold"><b>B</b></button><button class="an-command" data-command="italic"><i>I</i></button><button class="an-command" data-command="underline"><u>U</u></button><button class="an-command" data-command="strikeThrough"><s>S</s></button><button class="an-command" data-command="insertUnorderedList">•</button><button class="an-command" data-command="insertOrderedList">1.</button><label>A <input id="an-text-color" type="color" value="#ffffff"></label><label>▌ <input id="an-background-color" type="color" value="#ffff00"></label><button id="an-clear-background" type="button">▌✕</button><select id="an-font-size"><option value="1">Tiny</option><option value="2">Small</option><option value="3" selected>Normal</option><option value="4">Large</option><option value="5">Huge</option></select><label>🌫 <input id="an-opacity" type="range" min="10" max="100" step="5"></label></div><div id="an-placeholder">Выберите файл для редактирования</div><div id="an-editor-area"><div id="an-editor-name"><span id="an-filename"></span><span><span id="an-save-status">Сохранено</span><button id="an-export" type="button">⬇ .txt</button></span></div><div id="an-editor" contenteditable="true" spellcheck="false"></div></div></section></div><div id="an-style-picker"></div></section>`);
    bindWidgetEvents(); applyGeometry(); renderTree();
    app().find("#an-opacity").val(config().windowOpacity ?? 100);
    if (config().activeFileId && findById(config().tree, config().activeFileId)) openFile(config().activeFileId); else showPlaceholder();
    bindDrag(app(), app().find("#an-titlebar"), saveGeometry);
    bindDrag(widget(), widget(), () => { config().fab = { top: parseInt(widget().css("top")) || 0, left: parseInt(widget().css("left")) || 0 }; save(); }, true);
    const editor = app().find("#an-editor")[0];
    editor.addEventListener("keydown", (event) => event.stopPropagation());
    for (const type of ["wheel", "touchmove"]) {
        editor.addEventListener(type, (event) => event.stopPropagation(), { passive: true });
    }
    if (window.ResizeObserver) {
        resizeObserver = new ResizeObserver(() => { if (app().is(":visible")) saveGeometry(); });
        resizeObserver.observe(app()[0]);
    }
    $(window).on("resize.an-notes", () => { if (app().is(":visible")) { constrainGeometry(); saveGeometry(); } });
}

export function stopBackground() {
    if (editorDirty) saveEditor();
    activeFileId = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    $(window).off(".an-notes");
    $(document).off(".an-sidebar-resize");
    app().remove();
    widget().remove();
    initialized = false;
}

export function mount(container) {
    $(container).html(`<div class="an-control"><h3>Advanced Notes</h3><p>Плавающий блокнот остаётся поверх чата: в нём можно вести структурированные заметки и черновики.</p><div><button id="an-control-toggle" class="menu_button" type="button"></button><button id="an-control-center" class="menu_button" type="button">Центрировать окно</button><button id="an-control-reset" class="menu_button" type="button">Сбросить позиции</button></div><div><button id="an-backup-export" class="menu_button" type="button">Экспортировать все заметки</button><label class="menu_button" for="an-backup-import">Импортировать резервную копию</label><input id="an-backup-import" type="file" accept="application/json,.json" hidden></div></div>`);
    $(container).on("click", "#an-control-toggle", () => { toggleApp(); renderControls(container); });
    $(container).on("click", "#an-control-center", centerWindow);
    $(container).on("click", "#an-control-reset", () => { resetPosition(); renderControls(container); });
    $(container).on("click", "#an-backup-export", exportNotes);
    $(container).on("change", "#an-backup-import", function () { importNotes(this.files[0]); this.value = ""; });
    renderControls(container);
}

function renderControls(container) { $(container).find("#an-control-toggle").text(app().is(":visible") ? "Скрыть блокнот" : "Показать блокнот"); }
export function onShow(container) { renderControls(container); }
