import { getContext } from "../../core/stApi.js";
import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { t } from "../../core/i18n.js";
import { escapeHtml } from "../../shared/utils.js";
import { ChronicleApiService } from "./apiService.js";
import { listPresets, listFolders, getPreset, savePreset, deletePreset, saveFolder, deleteFolder } from "./presets.js";
import { listEntries, appendToEntry, replaceEntry, createEntryWithResolvedTitle, getRawLorebook, getNextPrefixNumber } from "./lorebookWriter.js";
import { buildMultiPresetPrompt, getPresetSaveConfig, parseChronicleResults } from "./presetCore.js";
import { openSimpleModal } from "../../shared/components/simpleModal.js";
import { getAutoState, initBackground as initAutoChroniclesBackground, runAutoChronicle, saveAutoState, setAutoUiRefresh, stopBackground as stopAutoChronicles } from "./autoChronicles.js";

const collapsedPresetFolders = new Set();
const manualRuns = new WeakMap();

export function initBackground() {
    initAutoChroniclesBackground();
}

export function stopBackground() { stopAutoChronicles(); }

export function unmount(container) {
    manualRuns.get(container)?.abort();
    setAutoUiRefresh(() => {});
}

export function mount(container) {
    $(container).html(`
        <div class="chr-panel">
            <nav id="chr-mode-tabs" class="chr-mode-tabs" aria-label="Разделы Хроник">
                <button class="menu_button active" data-mode="arcs">Из сообщений</button>
                <button class="menu_button" data-mode="chapters">Из глав</button>
                <button class="menu_button" data-mode="update">Актуализация</button>
                <button class="menu_button" data-mode="auto">Авто-Хроника</button>
            </nav>
            <div class="chr-global-actions">
                    <button id="chr-manage-presets-btn" class="menu_button" title="Редактор пресетов">
                        <i class="fa-solid fa-sliders"></i> Пресеты
                    </button>
                    <button id="chr-open-settings-btn" class="menu_button" title="Настройки генерации">
                        <i class="fa-solid fa-gear"></i> Настройки
                    </button>
            </div>

            <div id="chr-preset-manager" class="chr-preset-manager"></div>

            <div id="chr-mode-arcs-panel" class="chr-mode-panel">
                <div class="chr-range-row">
                    <span class="chr-field-label">Диапазон сообщений:</span>
                    <label class="chr-inline-field">От <input id="chr-from" type="number" min="0" value="0" /></label>
                    <label class="chr-inline-field">До <input id="chr-to" type="number" min="0" value="0" /></label>
                    <button id="chr-hide-range-btn" class="menu_button" title="Скрыть выбранные сообщения от AI"><i class="fa-solid fa-eye-slash"></i> Скрыть диапазон</button>
                </div>
                <div class="chr-row chr-stack">
                    <label class="chr-field-label">Пресеты (можно несколько):</label>
                    <div id="chr-preset-checkboxes-arcs" class="chr-preset-checkboxes"></div>
                </div>
            </div>

            <div id="chr-mode-chapters-panel" class="chr-mode-panel" hidden>
                <label class="chr-block-field">Лорбук-источник глав <select id="chr-source-lorebook-select"></select></label>
                <div id="chr-source-entries-list" class="chr-entry-list">
                    <p class="chr-empty-state">Выберите лорбук для загрузки глав</p>
                </div>
                <div class="chr-row chr-stack">
                    <label class="chr-field-label">Пресеты Летописи:</label>
                    <div id="chr-preset-checkboxes-chapters" class="chr-preset-checkboxes chr-preset-checkboxes--compact"></div>
                </div>
            </div>

            <div id="chr-mode-update-panel" class="chr-mode-panel" hidden>
                <label class="chr-block-field">Лорбук со старыми записями <select id="chr-update-lorebook-select"></select></label>
                <div id="chr-update-entries-list" class="chr-entry-list chr-entry-list--short">
                    <p class="chr-empty-state">Выберите лорбук и отметьте записи</p>
                </div>
                <label class="chr-check-label"><input type="checkbox" id="chr-include-chat-cb" checked /> Включить сообщения из чата (Новые события)</label>
                <div id="chr-range-row-update" class="chr-range-row">
                    <span class="chr-field-label">Диапазон сообщений:</span>
                    <label class="chr-inline-field">От <input id="chr-from-upd" type="number" min="1" value="1" /></label>
                    <label class="chr-inline-field">До <input id="chr-to-upd" type="number" min="1" value="1" /></label>
                </div>
                <div class="chr-row chr-stack">
                    <label class="chr-field-label">Инструкция для нейросети:</label>
                    <textarea id="chr-update-custom-prompt" class="chr-prompt-input" placeholder="Например: Сравни старое состояние отношений с новыми событиями..."></textarea>
                </div>
            </div>

            <div id="chr-mode-auto-panel" class="chr-mode-panel" hidden>
                <div id="chr-auto-panel" class="chr-auto-panel">
                    <label class="chr-check-label chr-auto-enabled"><input id="chr-auto-enabled" type="checkbox" /> Auto Chronicles</label>
                    <div class="chr-row chr-stack">
                        <label class="chr-field-label">Пресеты для авто-режима (можно несколько):</label>
                        <div id="chr-preset-checkboxes-auto" class="chr-preset-checkboxes"></div>
                    </div>
                    <div class="chr-auto-controls">
                        <label>Размер диапазона <input id="chr-auto-batch-size" type="number" min="1" value="30" /></label>
                        <label>Обработано до <input id="chr-auto-processed-until" type="number" min="-1" value="-1" /></label>
                        <label class="chr-check-label"><input id="chr-auto-hide" type="checkbox" /> Скрывать обработанный диапазон</label>
                        <button id="chr-auto-save-btn" class="menu_button">Сохранить Auto</button>
                        <button id="chr-auto-run-btn" class="menu_button">Обработать сейчас</button>
                    </div>
                    <div id="chr-auto-status" class="chr-auto-status"></div>
                </div>
            </div>

            <div class="chr-generation-actions">
                <button id="chr-generate-btn" class="menu_button">Сгенерировать</button>
                <button id="chr-reroll-btn" class="menu_button" disabled title="Перегенерировать текущий результат"><i class="fa-solid fa-dice"></i> Reroll</button>
            </div>
            <div id="chr-status" class="chr-status" aria-live="polite"></div>

            <div id="chr-multi-results-section" class="chr-results-section" hidden>
                <div class="chr-results-label">Результаты (Блоки можно объединять и удалять)</div>
                <div id="chr-chunks-container" class="chr-chunks-container"></div>
            </div>
        </div>
    `);

    refreshRange(container);
    refreshPresetSelect(container);
    refreshLorebookSelects(container);
    refreshAutoPanel(container);
    bindEvents(container);
    setAutoUiRefresh(() => refreshAutoPanel(container));
}

export function onShow(container) {
    refreshRange(container);
    refreshPresetSelect(container);
    refreshLorebookSelects(container);
    refreshAutoPanel(container);
}

function renderPresetManager(container) {
    const $box = $(container).find("#chr-preset-manager");
    const presets = listPresets();
    const folders = listFolders();

    $box.html(`
        <div class="chr-preset-list">
            ${buildPresetManagerFoldersHtml(presets)}
        </div>

        <div class="chr-folder-manager">
            <div class="chr-folder-manager-heading">Папки пресетов</div>
            <div class="chr-folder-list">
                ${folders.map((folder) => `<div class="chr-folder-item"><span>${escapeHtml(folder.name)}${folder.builtin ? ` <em class="chr-builtin-note">(встроенная)</em>` : ""}</span>${folder.builtin ? "" : `<span class="chr-folder-actions"><i class="fa-solid fa-pen chr-folder-rename" data-id="${folder.id}" title="Переименовать папку"></i><i class="fa-solid fa-trash chr-folder-delete" data-id="${folder.id}" title="Удалить папку"></i></span>`}</div>`).join("")}
            </div>
            <div id="chr-folder-create-row" class="chr-folder-create-row" hidden>
                <input id="chr-folder-name" type="text" placeholder="Название новой папки..." />
                <select id="chr-folder-category"><option value="arcs">Для сообщений</option><option value="chapters">Для глав</option></select>
                <button id="chr-folder-create-btn" class="menu_button" type="button">Создать папку</button>
            </div>
        </div>
        
        <div class="chr-preset-actions">
            <button id="chr-new-preset-btn" class="menu_button">Создать пресет</button>
            <button id="chr-new-folder-btn" class="menu_button">Создать папку</button>
            <button id="st_toolkit_reset_presets_btn" class="menu_button chr-danger-button" title="Вернуть все дефолтные пресеты к заводским настройкам">Сбросить дефолтные</button>
        </div>

        <div id="chr-preset-editor" class="chr-preset-editor">
            <div class="chr-editor-row">
                <input id="chr-preset-name" class="chr-editor-name" type="text" placeholder="Название пресета..." />
                <select id="chr-preset-category" class="chr-editor-category">
                    <option value="arcs">Для сообщений (Арки)</option>
                    <option value="chapters">Для глав (Летопись)</option>
                </select>
                <select id="chr-preset-folder" class="chr-editor-folder"></select>
            </div>
            <textarea id="chr-preset-prompt" class="chr-preset-prompt" placeholder="Текст системного промпта..."></textarea>
            <div class="chr-editor-row chr-editor-row--wrap">
                <label class="chr-editor-field">Лорбук <select id="chr-preset-lorebook"><option value="">Как в карточке</option>${getLorebookNames().map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join("")}</select></label>
                <label class="chr-editor-field">Тип записи <select id="chr-preset-status"><option value="selective">По ключам</option><option value="constant">Постоянная</option><option value="vectorized">Векторизированная</option></select></label>
                <label class="chr-editor-field chr-editor-field--small">Префикс <select id="chr-preset-prefix"><option value="">Нет</option><option value="Arc">Arc</option><option value="Chapter">Chapter</option><option value="Арка">Арка</option><option value="Глава">Глава</option></select></label>
            </div>
            <label class="chr-check-label"><input id="chr-preset-keys" type="checkbox" /> Генерировать ключи</label>
            <div class="chr-radio-row"><label><input type="radio" name="chr-preset-title-mode" value="dynamic" checked /> Динамическое название</label><label><input type="radio" name="chr-preset-title-mode" value="static" /> Статическое название</label></div>
            <label id="chr-preset-static-title-row" class="chr-block-field">Название записи <input id="chr-preset-static-title" type="text" /></label>
            <button id="chr-preset-save-btn" class="menu_button chr-success-button">Сохранить пресет</button>
        </div>
    `);

    let editingId = null;

    function openEditor(preset) {
        editingId = preset?.id || null;
        $box.find("#chr-preset-editor").css('display', 'flex');
        $box.find("#chr-preset-name").val(preset?.name || "");
        $box.find("#chr-preset-prompt").val(preset?.prompt || "");
        
        // Определяем категорию. Если пресет дефолтный и его ID из Глав — ставим Главы
        const isChapterBuiltin = preset?.builtin && ['chronicle_dry', 'master_status'].includes(preset?.id);
        const cat = preset?.category || (isChapterBuiltin ? 'chapters' : 'arcs');
        $box.find("#chr-preset-category").val(cat);
        populatePresetFolderSelect($box, cat, preset?.folderId);
        const save = getPresetSaveConfig(preset, getSettings().chronicle);
        $box.find("#chr-preset-lorebook").val(save.lorebook);
        $box.find("#chr-preset-status").val(save.status);
        $box.find("#chr-preset-prefix").val(save.prefixType);
        $box.find("#chr-preset-keys").prop("checked", save.generateKeys);
        $box.find(`input[name="chr-preset-title-mode"][value="${save.titleMode}"]`).prop("checked", true);
        $box.find("#chr-preset-static-title").val(save.staticTitle);
        $box.find("#chr-preset-static-title-row").toggle(save.titleMode === "static");
    }

    $box.find("#chr-new-preset-btn").on("click", () => openEditor(null));
    $box.find("#chr-new-folder-btn").on("click", () => $box.find("#chr-folder-create-row").prop("hidden", false));
    $box.find("#chr-folder-create-btn").on("click", () => {
        const folderId = saveFolder({
            name: $box.find("#chr-folder-name").val(),
            category: $box.find("#chr-folder-category").val(),
        });
        if (folderId) renderPresetManager(container);
    });
    $box.find(".chr-folder-delete").on("click", function () {
        if (confirm("Удалить папку? Пресеты в ней останутся без папки.")) {
            deleteFolder($(this).data("id"));
            renderPresetManager(container);
            refreshPresetSelect(container);
            refreshAutoPanel(container);
        }
    });
    $box.find(".chr-folder-rename").on("click", function () {
        const folder = listFolders().find((item) => item.id === $(this).data("id"));
        if (!folder) return;
        const name = prompt("Новое название папки:", folder.name);
        if (name?.trim()) {
            saveFolder({ id: folder.id, name, category: folder.category });
            renderPresetManager(container);
            refreshPresetSelect(container);
            refreshAutoPanel(container);
        }
    });
    $box.find('input[name="chr-preset-title-mode"]').on("change", function() {
        $box.find("#chr-preset-static-title-row").toggle($(this).val() === "static");
    });
    $box.find("#chr-preset-category").on("change", function () {
        populatePresetFolderSelect($box, $(this).val());
    });
    $box.find(".chr-preset-edit").on("click", function () { openEditor(getPreset($(this).data("id"))); });
    $box.find(".chr-preset-delete").on("click", function () {
        if (confirm("Точно удалить этот пресет?")) {
            deletePreset($(this).data("id"));
            renderPresetManager(container);
            refreshPresetSelect(container);
            refreshAutoPanel(container);
        }
    });
    $box.find("#chr-preset-save-btn").on("click", () => {
        const name = $box.find("#chr-preset-name").val().trim();
        const prompt = $box.find("#chr-preset-prompt").val().trim();
        const category = $box.find("#chr-preset-category").val();
        if (!name || !prompt) return;
        const titleMode = $box.find('input[name="chr-preset-title-mode"]:checked').val();
        const staticTitle = $box.find("#chr-preset-static-title").val().trim();
        if (titleMode === "static" && !staticTitle) return;
        savePreset({ id: editingId, name, prompt, category, folderId: $box.find("#chr-preset-folder").val(), save: {
            lorebook: $box.find("#chr-preset-lorebook").val(),
            status: $box.find("#chr-preset-status").val(),
            generateKeys: $box.find("#chr-preset-keys").is(":checked"),
            prefixType: $box.find("#chr-preset-prefix").val(),
            titleMode,
            staticTitle,
        } });
        renderPresetManager(container);
        refreshPresetSelect(container);
        refreshAutoPanel(container);
    });
}

function refreshRange(container) {
    const messages = getContext().chat || [];
    const lastIndex = messages.length - 1;
    const firstVisibleIndex = messages.findIndex((message) => !message?.is_system);
    const from = firstVisibleIndex === -1 ? 0 : firstVisibleIndex;

    $(container).find("#chr-from").attr("max", Math.max(lastIndex, 0)).val(from);
    $(container).find("#chr-to").attr("max", Math.max(lastIndex, 0)).val(Math.max(lastIndex, 0));
    $(container).find("#chr-hide-range-btn").prop("disabled", messages.length === 0);
}

function splitPresetsByCategory() {
    const allPresets = listPresets();
    return {
        arcPresets: allPresets.filter((preset) => getPresetCategory(preset) === "arcs"),
        chapterPresets: allPresets.filter((preset) => getPresetCategory(preset) === "chapters"),
    };
}

function getPresetFolderGroups(presetsList, category) {
    const folders = listFolders(category);
    const knownFolderIds = new Set(folders.map((folder) => folder.id));
    const groups = folders.map((folder) => ({ ...folder, presets: [] }));
    const unassigned = [];

    presetsList.forEach((preset) => {
        const group = groups.find((folder) => folder.id === preset.folderId);
        if (group && knownFolderIds.has(preset.folderId)) group.presets.push(preset);
        else unassigned.push(preset);
    });
    if (unassigned.length) groups.push({ id: "unassigned", name: "Без папки", presets: unassigned });
    return groups.filter((group) => group.presets.length);
}

function buildPresetItemHtml(preset) {
    return `<div class="chr-preset-item" data-id="${preset.id}">
        <span>${escapeHtml(preset.name)}${preset.builtin ? ` <em class="chr-builtin-note">(встроенный)</em>` : ""}</span>
        <span class="chr-preset-item-actions">
            <i class="fa-solid fa-pen chr-preset-edit" data-id="${preset.id}" title="Редактировать"></i>
            ${preset.builtin ? "" : `<i class="fa-solid fa-trash chr-preset-delete" data-id="${preset.id}" title="Удалить"></i>`}
        </span>
    </div>`;
}

function buildPresetManagerFoldersHtml(presets) {
    return ["arcs", "chapters"].flatMap((category) => getPresetFolderGroups(
        presets.filter((preset) => getPresetCategory(preset) === category),
        category,
    ).map((folder) => `<details class="chr-preset-folder" data-folder-key="manager-${folder.id}" ${collapsedPresetFolders.has(`manager-${folder.id}`) ? "" : "open"}>
        <summary><i class="fa-solid fa-folder"></i>${escapeHtml(folder.name)} <span>${folder.presets.length}</span></summary>
        <div class="chr-preset-folder-content">${folder.presets.map(buildPresetItemHtml).join("")}</div>
    </details>`)).join("");
}

function getPresetCategory(preset) {
    const chapterBuiltinIds = ["chronicle_dry", "master_status"];
    return preset.category || (chapterBuiltinIds.includes(preset.id) ? "chapters" : "arcs");
}

function populatePresetFolderSelect($box, category, selectedFolderId = "") {
    const folders = listFolders(category);
    $box.find("#chr-preset-folder").html(`<option value="">Без папки</option>${folders.map((folder) => `<option value="${escapeHtml(folder.id)}">${escapeHtml(folder.name)}</option>`).join("")}`).val(selectedFolderId || "");
}

function buildPresetCheckboxesHtml(presetsList, selectedIds) {
    const category = presetsList[0] ? getPresetCategory(presetsList[0]) : "arcs";
    return getPresetFolderGroups(presetsList, category).map((folder) => {
        const folderKey = `${category}-${folder.id}`;
        const allSelected = folder.presets.length > 0 && folder.presets.every((preset) => selectedIds.includes(preset.id));
        return `
        <details class="chr-preset-folder" data-folder-key="${folderKey}" ${collapsedPresetFolders.has(folderKey) ? "" : "open"}>
            <summary><i class="fa-solid fa-folder"></i><span class="chr-preset-folder-name">${escapeHtml(folder.name)}</span><span class="chr-preset-folder-count">${folder.presets.length}</span><label class="chr-preset-folder-select"><input type="checkbox" class="chr-preset-folder-select-all" ${allSelected ? "checked" : ""} /> Все</label></summary>
            <div class="chr-preset-folder-content">${folder.presets.map((preset) => {
                const isChecked = selectedIds.includes(preset.id) ? "checked" : "";
                return `<label class="chr-preset-option">
                    <input type="checkbox" class="chr-preset-cb" value="${preset.id}" ${isChecked} />
                    <span>${escapeHtml(preset.name)}${preset.builtin ? ` <em class="chr-builtin-note">(встроенный)</em>` : ""}</span>
                </label>`;
            }).join("")}</div>
        </details>`;
    }).join("");
}

function refreshAutoPanel(container) {
    const context = getContext();
    const chatId = context.getCurrentChatId?.() || context.chatId;
    const messages = context.chat || [];
    const $panel = $(container).find("#chr-auto-panel");
    if (!$panel.length) return;

    // Список пресетов для авто-режима не зависит от того, открыт ли чат —
    // рендерим его в любом случае, чтобы галочки не терялись при переключении чатов.
    const { arcPresets } = splitPresetsByCategory();
    const currentPresetIds = chatId ? getAutoState(chatId, messages.length).presetIds : [];
    $panel.find("#chr-preset-checkboxes-auto").html(buildPresetCheckboxesHtml(arcPresets, currentPresetIds));

    if (!chatId) {
        $panel.find("input, button").prop("disabled", true);
        $panel.find("#chr-auto-status").text("Откройте чат, чтобы настроить Auto Chronicles.");
        return;
    }

    const state = getAutoState(chatId, messages.length);
    const start = state.processedUntil + 1;
    const end = start + state.batchSize - 1;
    $panel.find("input, button").prop("disabled", false);
    $panel.find("#chr-auto-enabled").prop("checked", state.enabled);
    $panel.find("#chr-auto-batch-size").val(state.batchSize);
    $panel.find("#chr-auto-processed-until").attr("max", messages.length - 1).val(state.processedUntil);
    $panel.find("#chr-auto-hide").prop("checked", state.autoHide);
    $panel.find("#chr-auto-status").text(`Auto Chronicles: ${state.enabled ? "ON" : "OFF"}. Обработано до: ${state.processedUntil}. Следующий диапазон: ${start}-${end}. Статус: ${state.status}. Пресеты: ${state.presetIds.length ? state.presetIds.length : "не выбраны!"}`);
}

function refreshPresetSelect(container) {
    const settings = getSettings().chronicle;
    const { arcPresets, chapterPresets } = splitPresetsByCategory();

    function buildHtml(presetsList, savedSelectionKey) {
        let current = settings[savedSelectionKey] || [];
        if (!Array.isArray(current)) current = [current];
        if (current.length === 0 && presetsList.length > 0) current = [presetsList[0].id];
        return buildPresetCheckboxesHtml(presetsList, current);
    }

    $(container).find("#chr-preset-checkboxes-arcs").html(buildHtml(arcPresets, 'lastPresetIdArcs'));
    $(container).find("#chr-preset-checkboxes-chapters").html(buildHtml(chapterPresets, 'lastPresetIdChapters'));
}

function getLorebookNames() {
    const names = [];
    $("#world_editor_select option").each(function () {
        const val = $(this).val();
        if (val !== "") names.push($(this).text());
    });
    return names;
}

function refreshLorebookSelects(container) {
    const names = getLorebookNames();
    const selects = [
        $(container).find("#chr-source-lorebook-select"),
        $(container).find("#chr-update-lorebook-select")
    ];
    selects.forEach(($select) => {
        const current = $select.val();
        $select.empty().append(`<option value="" disabled selected>Выберите лорбук</option>`);
        names.forEach((n) => $select.append(`<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`));
        if (current) $select.val(current);
    });
}

async function loadSourceEntries(container, lorebookName, isUpdateTab = false) {
    const listId = isUpdateTab ? "#chr-update-entries-list" : "#chr-source-entries-list";
    const cbClass = isUpdateTab ? "chr-source-entry-cb-update" : "chr-source-entry-cb";
    const dataKey = isUpdateTab ? "sourceEntriesUpdate" : "sourceEntries";

    const $list = $(container).find(listId);
    $list.html(`<p class="chr-empty-state">Загрузка...</p>`);
    try {
        const raw = await getRawLorebook(lorebookName);
        const entries = Object.values(raw.entries || {});
        if (entries.length === 0) { $list.html(`<p class="chr-empty-state">Нет записей</p>`); return; }
        
        $list.empty();
        entries.forEach((e) => {
            const title = e.comment || e.key?.join(", ") || `#${e.uid}`;
            $list.append(`
                <label class="chr-entry-option">
                    <input type="checkbox" class="${cbClass}" value="${e.uid}" />
                    <span>${escapeHtml(title)}</span>
                </label>
            `);
        });
        $(container).data(dataKey, raw.entries);
    } catch (err) {
        $list.html('<p class="chr-error-state"></p>').children().text(`Ошибка: ${err.message}`);
    }
}

function openSettingsModal() {
    const settings = getSettings().chronicle;
    const profiles = ChronicleApiService.listProfiles();
    const profileOptions = profiles.map(p => `<option value="${escapeHtml(p.name)}" ${settings.lastProfile === p.name ? 'selected' : ''}>${escapeHtml(p.name)}</option>`).join("");

    openSimpleModal({
        moduleId: "chronicle",
        id: "chr-settings-modal",
        headerHtml: `<span><i class="fa-solid fa-gear"></i> Настройки Хроники</span><button id="chr-set-close" class="stt-icon-btn">✕</button>`,
        bodyHtml: `
            <div class="stt-panel chr-settings-panel">
                <label class="chr-field">Язык <select id="chr-set-lang"><option value="ru" ${settings.language === 'ru' ? 'selected' : ''}>Русский</option><option value="en" ${settings.language === 'en' ? 'selected' : ''}>English</option></select></label>
                <label class="chr-field">Профиль <select id="chr-set-profile"><option value="" disabled ${!settings.lastProfile ? 'selected' : ''}>Выберите профиль</option>${profileOptions}</select></label>
                <div class="chr-settings-row">
                    <label class="chr-field">Температура <input id="chr-set-temp" type="number" min="0" max="2" step="0.1" value="${settings.temperature ?? 0.7}" /></label>
                    <label class="chr-field">Токены <input id="chr-set-tokens" type="number" min="50" step="50" value="${settings.maxTokens || 800}" /></label>
                </div>
                
                <hr class="chr-settings-divider">
                <h4 class="chr-settings-heading">Параметры сохранения записей</h4>
                
                <label class="chr-field">Позиция вставки
                    <select id="chr-set-position">
                        <option value="0" ${settings.position == 0 ? 'selected' : ''}>↑Перс. (Перед описанием)</option>
                        <option value="1" ${settings.position == 1 ? 'selected' : ''}>↓Перс. (После описания)</option>
                        <option value="2" ${settings.position == 2 ? 'selected' : ''}>↑ПС (Перед примерами)</option>
                        <option value="3" ${settings.position == 3 ? 'selected' : ''}>↓ПС (После примеров)</option>
                        <option value="4" ${settings.position == 4 ? 'selected' : ''}>↑АЗ (Перед заметкой автора)</option>
                        <option value="5" ${settings.position == 5 ? 'selected' : ''}>↓АЗ (После заметки автора)</option>
                        <option value="6" ${settings.position == 6 ? 'selected' : ''}>На глуб. (В чате)</option>
                    </select>
                </label>
                <label class="chr-field">Статус
                    <select id="chr-set-status">
                        <option value="selective" ${settings.status === 'selective' ? 'selected' : ''}>По ключам (Selective)</option>
                        <option value="constant" ${settings.status === 'constant' ? 'selected' : ''}>Постоянно (Constant)</option>
                        <option value="vectorized" ${settings.status === 'vectorized' ? 'selected' : ''}>Векторизированная (Vectorized)</option>
                    </select>
                </label>
                <label class="chr-field chr-field--inline">
                    <input type="checkbox" id="chr-set-keys-cb" ${settings.generateKeys ? 'checked' : ''} /> Генерировать ключи (AI)
                </label>
            </div>
        `,
        footerHtml: `<button id="chr-set-save" class="menu_button chr-modal-save">Сохранить настройки</button>`,
        onOpen: (modal) => {
            modal.find("#chr-set-close").on("click", () => modal.remove());
            modal.find("#chr-set-save").on("click", () => {
                settings.language = modal.find("#chr-set-lang").val();
                settings.lastProfile = modal.find("#chr-set-profile").val();
                settings.temperature = parseFloat(modal.find("#chr-set-temp").val());
                settings.maxTokens = parseInt(modal.find("#chr-set-tokens").val(), 10);
                settings.position = parseInt(modal.find("#chr-set-position").val(), 10);
                settings.status = modal.find("#chr-set-status").val();
                settings.generateKeys = modal.find("#chr-set-keys-cb").is(":checked");
                saveSettings();
                modal.remove();
            });
        }
    });
}

function bindEvents(container) {
    const $c = $(container);
    $c.on("click", ".chr-preset-folder > summary", function () {
        const details = this.parentElement;
        setTimeout(() => {
            const key = details.dataset.folderKey;
            if (!key) return;
            if (details.open) collapsedPresetFolders.delete(key);
            else collapsedPresetFolders.add(key);
        });
    });
    $c.on("click", ".chr-preset-folder-select", (event) => event.stopPropagation());
    $c.on("change", ".chr-preset-folder-select-all", function () {
        const $folder = $(this).closest(".chr-preset-folder");
        $folder.find(".chr-preset-cb").prop("checked", this.checked);
    });
// Добавляем кнопку справки ко всем заголовкам выбора пресетов
// Добавляем кнопку справки ко всем заголовкам выбора пресетов (СЛЕВА и без фона)
    const presetLabels = $c.find(".chr-field-label:contains('Пресет')");
    presetLabels.each(function() {
        if ($(this).find(".chr-help-btn").length === 0) {
            $(this).prepend(`
                <button class="chr-help-btn" type="button" style="background: transparent !important; border: none !important; box-shadow: none !important; margin-right: 6px; padding: 0; opacity: 1 !important; color: var(--stt-ink-text, inherit); cursor: pointer; display: inline-flex; align-items: center; font-size: 1.1em;">
                    <i class="fa-solid fa-circle-question"></i>
                </button>
            `);
        }
    });

    // Обработчик клика по кнопке справки
    $(document).off("click", ".chr-help-btn").on("click", ".chr-help-btn", function() {
        $("#chr-help-modal").remove();
        const modalHtml = `
            <div id="chr-help-modal" class="stt-simple-modal" data-module="chronicle" style="width: 700px; z-index: 10005;">
                <div class="stt-simple-header">
                    Справка по пресетам
                    <button class="stt-icon-btn" id="chr-close-help" type="button">
                        <i class="fa-solid fa-xmark"></i>
                    </button>
                </div>
                <div class="stt-simple-body" style="max-height: 60dvh; overflow-y: auto;">
                    <ul style="padding-left: 20px; display: grid; gap: 16px; margin: 0; color: var(--stt-ink-text); font-size: 0.9em; line-height: 1.4;">
                        <li>
                            <strong>1. Main entry — 4-Step Narrative:</strong><br>
                            <em>Для чего:</em> Быстрая универсальная летопись сцены или арки.<br>
                            <em>Что внутри:</em> Последовательные блоки Setup, Escalation, Outcome и Current State: завязка, развитие, итог и факты для продолжения истории.
                        </li>
                        <li>
                            <strong>2. Main entry (Основной лог: сюжет, факты и атмосфера):</strong><br>
                            <em>Для чего:</em> Фундаментальная летопись для конца больших арок.<br>
                            <em>Что внутри:</em> Название арки, краткий пересказ событий (3-5 предложений), жесткий список фактов (ранения, лут, статус NPC, локации) и анализ химии между персонажами.
                        </li>
                        <li>
                            <strong>3. Relationship Current (Поведенческая реальность):</strong><br>
                            <em>Для чего:</em> Фиксирует актуальное поведение в быту, без оглядки на прошлое.<br>
                            <em>Что внутри:</em> Активные поведенческие паттерны, списки устаревших привычек (чего больше не делают) и текущее неразрешенное напряжение между героями.
                        </li>
                        <li>
                            <strong>4. Psychological Legacy (Травмы, триггеры, регуляция):</strong><br>
                            <em>Для чего:</em> Жесткий трекер ментального здоровья. Предотвращает внезапные "исцеления" нейросетью.<br>
                            <em>Что внутри:</em> Активные травмы, их происхождение, неизменяемые триггеры, паттерны реакции (ступор, агрессия) и методы регуляции (что помогает, а что делает хуже).
                        </li>
                        <li>
                            <strong>5. Conflict State (Угрозы, союзники, таймеры):</strong><br>
                            <em>Для чего:</em> Тактический "квест-лог" сюжета.<br>
                            <em>Что внутри:</em> Активные угрозы (фракции и цели), открытые сюжетные вопросы, надежность союзников и "Тикающие часы" — критические проблемы с дедлайном.
                        </li>
                        <li>
                            <strong>6. Sexual Dynamics & Intimacy (Секс, кинки, лимиты):</strong><br>
                            <em>Для чего:</em> Интимность как психологическое продолжение отношений.<br>
                            <em>Что внутри:</em> Общий вайб (баланс сил, кто инициирует), активные и базовые кинки, жесткие лимиты, сексуальные триггеры и требования к aftercare.
                        </li>
                        <li>
                            <strong>7. Epistemic Matrix (Кто что знает):</strong><br>
                            <em>Для чего:</em> Трекер взаимных знаний и жесткая защита от метагейминга.<br>
                            <em>Что внутри:</em> Строго подтвержденные наблюдаемые факты друг о друге (привычки, навыки), активные заблуждения, умышленные секреты и "Табуированная пустота" (то, о чем оба молчат).
                        </li>
                        <li>
                            <strong>8. Stronghold & Survival (База, ресы, логистика):</strong><br>
                            <em>Для чего:</em> Хардкорное выживание. Физика, износ и дефицит.<br>
                            <em>Что внутри:</em> Уязвимости укрытия, жесткий подсчет запасов, инвентарь на теле каждого с учетом поломок и логистический таймер (что сломается в ближайшие 24-48 часов).
                        </li>
                        <li>
                            <strong>9. Auto-Chronicle (Авто-выжимка, факты):</strong><br>
                            <em>Для чего:</em> Для фонового авто-обновления Хроник.<br>
                            <em>Что внутри:</em> Телеграфная выжимка (2-3 предложения) на английском. Только сухие факты: действия, решения и физические последствия. Никаких эмоций.
                        </li>
                        <li>
                            <strong>10. Investigation Board (Детектив: улики, подозреваемые, теории):</strong><br>
                            <em>Для чего:</em> Ведение активного расследования без смешения доказательств и догадок.<br>
                            <em>Что внутри:</em> Подтвержденные улики, подозреваемые, рабочие теории, противоречия и следующие шаги.
                        </li>
                        <li>
                            <strong>11. Chronicle Update Protocol (Сухая выжимка сюжета):</strong><br>
                            <em>Для чего:</em> Ручной прогон больших объемов текста <strong>(срез от 10 Глав)</strong>.<br>
                            <em>Что внутри:</em> Хронология сюжета без "вайба". Только чистые, универсальные факты: ключевые действия, перемещения, важные решения и глобальные изменения. Пишется на английском.
                        </li>
                        <li>
                            <strong>12. Master Status Update (Текущий срез: психика и политика):</strong><br>
                            <em>Для чего:</em> Масштабный чек-лист для ИИ на основе <strong>среза от 10 Глав</strong>.<br>
                            <em>Что внутри:</em> Финальный "снимок" состояния мира. Общий профиль героя, актуальный баланс сил в отношениях и список значимых фигур (союзников, оппонентов, важных NPC).
                        </li>
                    </ul>
                </div>
            </div>
        `;
        $("body").append(modalHtml);
        $("#chr-close-help").on("click", () => $("#chr-help-modal").remove());
    });

    $c.find('#chr-mode-tabs button').on('click', function() {
        $c.find('#chr-mode-tabs button').removeClass('active');
        $(this).addClass('active');
        const mode = $(this).data('mode');
        $c.find('.chr-mode-panel').prop('hidden', true);
        $c.find(`#chr-mode-${mode}-panel`).prop('hidden', false);
        $c.find('.chr-generation-actions').toggle(mode !== 'auto');
    });

    $c.find('#chr-manage-presets-btn').on('click', () => {
        const $box = $c.find("#chr-preset-manager");
        $box.toggle();
        if ($box.is(":visible")) renderPresetManager(container);
    });

    $c.find('#chr-open-settings-btn').on('click', openSettingsModal);

    // Галочка включения/отключения чата в обновлении
    $c.find("#chr-include-chat-cb").on("change", function() {
        if ($(this).is(":checked")) {
            $c.find("#chr-range-row-update").slideDown();
        } else {
            $c.find("#chr-range-row-update").slideUp();
        }
    });

    $c.find("#chr-source-lorebook-select").on("change", function() {
        if ($(this).val()) loadSourceEntries(container, $(this).val());
    });
    $c.find("#chr-update-lorebook-select").on("change", function() {
        if ($(this).val()) loadSourceEntries(container, $(this).val(), true);
    });

    $c.find("#chr-hide-range-btn").on("click", () => hideRange(container));

    $c.find("#chr-auto-save-btn").on("click", () => {
        const context = getContext();
        const chatId = context.getCurrentChatId?.() || context.chatId;
        if (!chatId) return;
        const current = getAutoState(chatId, (context.chat || []).length);
        const enabled = $c.find("#chr-auto-enabled").is(":checked");
        const batchSize = Math.max(1, parseInt($c.find("#chr-auto-batch-size").val(), 10) || 30);
        const selectedPresetIds = $c.find("#chr-preset-checkboxes-auto .chr-preset-cb:checked").map(function() { return $(this).val(); }).get();
        let processedUntil = parseInt($c.find("#chr-auto-processed-until").val(), 10);
        if (!Number.isInteger(processedUntil)) processedUntil = current.processedUntil;
        if (enabled && !current.enabled && processedUntil === -1) {
            const selectedTo = parseInt($c.find("#chr-to").val(), 10);
            processedUntil = Number.isInteger(selectedTo) ? selectedTo : (context.chat || []).length - 1;
        }
        saveAutoState(chatId, {
            enabled,
            batchSize,
            presetIds: selectedPresetIds,
            autoHide: $c.find("#chr-auto-hide").is(":checked"),
            processedUntil,
            status: "Готово",
        }, (context.chat || []).length);
    });

    $c.find("#chr-auto-run-btn").on("click", async () => {
        await runAutoChronicle({ force: true });
        refreshAutoPanel(container);
    });

    $c.find("#chr-generate-btn, #chr-reroll-btn").on("click", () => runGenerate(container));
}

function setStatus(container, text, isError = false) {
    const $status = $(container).find("#chr-status");
    $status.text(text || "").toggleClass("chr-status-error", isError);
}

function buildRangeMessages(container) {
    const messages = getContext().chat || [];
    const from = Math.max(0, parseInt($(container).find("#chr-from").val(), 10));
    const to = Math.min(messages.length - 1, parseInt($(container).find("#chr-to").val(), 10));
    const result = [];
    for (let i = from; i <= to; i++) {
        if (messages[i]) {
            // Универсальный пылесос для визуального мусора
            let cleanText = (messages[i].mes || "")
                .replace(/<(comics|image|picture|figure|gallery)[^>]*>[\s\S]*?<\/\1>\n*/gi, "") // 1. Вырезаем кастомные блоки целиком
                .replace(/!\[[^\]]*\]\([^)]+\)\n*/g, "") // 2. Вырезаем стандартные маркдаун-картинки
                .replace(/<img[^>]*>\n*/gi, "") // 3. Вырезаем одинокие HTML-теги картинок
                .trim();
                
            result.push({ role: messages[i].is_user ? "user" : "assistant", content: cleanText });
        }
    }
    return result;
}

async function hideRange(container) {
    const messages = getContext().chat || [];
    const from = parseInt($(container).find("#chr-from").val(), 10);
    const to = parseInt($(container).find("#chr-to").val(), 10);

    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < from || to >= messages.length) {
        setStatus(container, "Ошибка: укажите существующий диапазон сообщений.", true);
        return;
    }

    const context = getContext();
    const execute = context.executeSlashCommandsWithOptions || context.executeSlashCommands;
    if (typeof execute !== "function") {
        setStatus(container, "Ошибка: штатная команда скрытия сообщений недоступна.", true);
        return;
    }

    try {
        await execute.call(context, `/hide ${from}-${to}`);
        refreshRange(container);
        setStatus(container, `Сообщения ${from}-${to} скрыты от AI.`);
    } catch (error) {
        setStatus(container, `Ошибка скрытия: ${error.message}`, true);
    }
}

async function runGenerate(container) {
    const $c = $(container);
    const settings = getSettings().chronicle;
    if (!settings.lastProfile) { setStatus(container, "Ошибка: Выберите профиль API в Настройках!", true); return; }

    const isArcs = $c.find('#chr-mode-tabs button[data-mode="arcs"]').hasClass('active');
    const isUpdate = $c.find('#chr-mode-tabs button[data-mode="update"]').hasClass('active');
    
    let contextMessages = [];
    let presetIds = [];
    let combinedPrompt = "";

    if (isArcs) {
        contextMessages = buildRangeMessages(container);
        if (contextMessages.length === 0) { setStatus(container, "Диапазон сообщений пуст!", true); return; }
        presetIds = $c.find("#chr-preset-checkboxes-arcs .chr-preset-cb:checked").map(function() { return $(this).val(); }).get();
        if (presetIds.length === 0) { setStatus(container, "Выберите пресет!", true); return; }
        settings.lastPresetIdArcs = presetIds;

    } else if (isUpdate) {
        const sourceEntriesMap = $c.data('sourceEntriesUpdate') || {};
        const selectedUids = $c.find(".chr-source-entry-cb-update:checked").map(function() { return $(this).val(); }).get();
        if (selectedUids.length === 0) { setStatus(container, "Отметьте хотя бы одну старую запись!", true); return; }
        
        const oldEntriesText = selectedUids.map(uid => `[СТАРАЯ ЗАПИСЬ]:\n${sourceEntriesMap[uid]?.content || ""}`).join("\n\n");
        
        const includeChat = $c.find("#chr-include-chat-cb").is(":checked");
        let chatText = "";
        
        if (includeChat) {
            const chatMessages = buildRangeMessages(container);
            chatText = "\n\nНОВЫЕ СОБЫТИЯ (ЧАТ):\n" + chatMessages.map(m => `${m.role === 'user' ? 'User' : 'Char'}: ${m.content}`).join("\n");
        }
        
        combinedPrompt = $c.find("#chr-update-custom-prompt").val().trim();
        if (!combinedPrompt) { setStatus(container, "Напишите инструкцию для нейросети!", true); return; }
        
        contextMessages = [{ role: "user", content: `ТЕКУЩИЕ ЗАПИСИ ЛОРБУКА:\n${oldEntriesText}${chatText}` }];
        
    } else {
        const sourceEntriesMap = $c.data('sourceEntries') || {};
        const selectedUids = $c.find(".chr-source-entry-cb:checked").map(function() { return $(this).val(); }).get();
        if (selectedUids.length === 0) { setStatus(container, "Отметьте хотя бы одну главу!", true); return; }
        
        const combinedText = selectedUids.map(uid => sourceEntriesMap[uid]?.content || "").join("\n\n");
        contextMessages = [{ role: "user", content: `Текст глав для анализа:\n${combinedText}` }];
        presetIds = $c.find("#chr-preset-checkboxes-chapters .chr-preset-cb:checked").map(function() { return $(this).val(); }).get();
        if (presetIds.length === 0) { setStatus(container, "Выберите пресет!", true); return; }
        settings.lastPresetIdChapters = presetIds;
    }

    // --- УМНАЯ СБОРКА ПРОМПТОВ ДЛЯ РАЗДЕЛЕНИЯ НА КАРТОЧКИ ---
    if (!isUpdate) {
        combinedPrompt = buildMultiPresetPrompt(presetIds.map(getPreset).filter(Boolean), settings.language);
    }

    if (isUpdate && settings.generateKeys) {
        const keyInstruction = settings.language === "ru" 
            ? "\n\nВАЖНО: В самом конце своего ответа, с новой строки, напиши 'KEYWORDS: ' и перечисли 3-7 ключевых слов для этого текста через запятую."
            : "\n\nIMPORTANT: At the very end of your response, on a new line, write 'KEYWORDS: ' and list 3-7 keywords separated by commas.";
        combinedPrompt += keyInstruction;
    }

    saveSettings();
    $c.find("#chr-generate-btn, #chr-reroll-btn").prop("disabled", true);
    setStatus(container, "Нейросеть думает...");
    const controller = new AbortController();
    manualRuns.set(container, controller);

    try {
        let text = await ChronicleApiService.generate({
            profileName: settings.lastProfile,
            systemPrompt: combinedPrompt,
            contextMessages,
            temperature: settings.temperature ?? 0.7,
            maxTokens: settings.maxTokens || 800,
            language: settings.language || "ru",
            signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        
        text = text.replace(/\*/g, ""); 
        
        const results = isUpdate
            ? parseChronicleResults(text, ["update"])
            : parseChronicleResults(text, presetIds);
        renderMultiChunks(container, results);
        setStatus(container, "");
    } catch (err) {
        if (!controller.signal.aborted) setStatus(container, err.message, true);
    } finally {
        manualRuns.delete(container);
        $c.find("#chr-generate-btn").prop("disabled", false);
        $c.find("#chr-reroll-btn").prop("disabled", false);
    }
}

async function renderMultiChunks(container, results) {
    const $out = $(container).find("#chr-chunks-container");
    $out.empty();
    
    const lbNames = getLorebookNames();
    const defaultLb = $(container).find("#chr-source-lorebook-select").val() || $(container).find("#chr-update-lorebook-select").val();

    results.forEach((result, index) => {
        const preset = getPreset(result.presetId);
        const save = getPresetSaveConfig(preset, getSettings().chronicle);
        const title = save.titleMode === "static" ? save.staticTitle : (result.title || `Запись ${index + 1}`);
        const content = result.content;
        const keysStr = save.generateKeys ? result.keys.join(", ") : "";
        const prefixEnabled = Boolean(save.prefixType);
        const lorebook = save.lorebook || defaultLb;

        const chunkHtml = `
        <div class="chr-chunk-box">
            ${preset ? `<div class="chr-chunk-preset">Пресет: ${escapeHtml(preset.name)}</div>` : ""}
            
            <!-- Кнопка удаления блока -->
            <button class="chunk-delete-btn menu_button" title="Удалить карточку">
                <i class="fa-solid fa-trash"></i>
            </button>

            <textarea class="chunk-text">${escapeHtml(content)}</textarea>
            
            <div class="chr-chunk-targets">
                <label><input type="radio" name="chunk-target-${index}" value="new" checked class="chunk-target-radio" /> В новую запись</label>
                <label><input type="radio" name="chunk-target-${index}" value="existing" class="chunk-target-radio" /> В существующую</label>
            </div>

            <div class="chunk-new-form chr-chunk-form">
                <div class="chr-chunk-row">
                    <label class="chr-check-label">
                        <input type="checkbox" class="chunk-use-prefix-cb" ${prefixEnabled ? "checked" : ""} /> Префикс:
                    </label>
                    <select class="chunk-prefix-type">
                        <option value="Arc" ${save.prefixType === "Arc" ? "selected" : ""}>Arc</option>
                        <option value="Chapter" ${save.prefixType === "Chapter" ? "selected" : ""}>Chapter</option>
                        <option value="Арка" ${save.prefixType === "Арка" ? "selected" : ""}>Арка</option>
                        <option value="Глава" ${save.prefixType === "Глава" ? "selected" : ""}>Глава</option>
                    </select>
                    <input type="number" class="chunk-prefix-num" value="1" min="1" />
                </div>
                <div class="chr-chunk-row chr-chunk-row--fields">
                    <input type="text" class="chunk-title" placeholder="Название записи..." value="${escapeHtml(title)}" />
                    <input type="text" class="chunk-keys" placeholder="Ключи (через запятую)..." value="${escapeHtml(keysStr)}" />
                    <select class="chunk-status-select"><option value="selective" ${save.status === "selective" ? "selected" : ""}>По ключам</option><option value="constant" ${save.status === "constant" ? "selected" : ""}>Постоянная</option><option value="vectorized" ${save.status === "vectorized" ? "selected" : ""}>Векторизированная</option></select>
                </div>
            </div>

            <div class="chunk-existing-form chr-chunk-existing-form" hidden>
                <select class="chunk-entry-select"><option value="" disabled selected>Сначала выберите лорбук ниже</option></select>
                <select class="chunk-mode-select">
                    <option value="append">Дописать</option>
                    <option value="replace">Заменить</option>
                </select>
            </div>
            
            <div class="chr-chunk-footer">
                <div>
                    <button class="chunk-merge-up menu_button" title="Приклеить текст к верхней карточке" ${index > 0 ? "" : "hidden"}><i class="fa-solid fa-arrow-up"></i> Объединить вверх</button>
                </div>
                <div class="chr-chunk-save-actions">
                    <select class="chunk-lorebook-select" data-preset-id="${escapeHtml(result.presetId || "")}" data-static-title="${save.titleMode === "static" ? "true" : "false"}">
                        <option value="" disabled selected>Лорбук для сохранения...</option>
                        ${lbNames.map(n => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join("")}
                    </select>
                    <button class="chunk-save-btn menu_button chr-success-button"><i class="fa-solid fa-floppy-disk"></i> Сохранить</button>
                </div>
            </div>
            <div class="chunk-status" aria-live="polite"></div>
        </div>
        `;
        $out.append(chunkHtml);
    });

    // Удаление карточки
    $out.find(".chunk-delete-btn").on("click", function() {
        $(this).closest(".chr-chunk-box").fadeOut(200, function() { $(this).remove(); });
    });

    $out.find(".chunk-target-radio").on("change", function() {
        const $box = $(this).closest(".chr-chunk-box");
        const isNew = $(this).val() === "new";
        $box.find(".chunk-new-form").prop("hidden", !isNew);
        $box.find(".chunk-existing-form").prop("hidden", isNew);
    });

    $out.find(".chunk-lorebook-select").on("change", async function() {
        const lbName = $(this).val();
        const $box = $(this).closest(".chr-chunk-box");
        const $entrySelect = $box.find(".chunk-entry-select");
        $entrySelect.empty().append('<option value="" disabled selected>Загрузка...</option>');
        try {
            const entries = await listEntries(lbName);
            $entrySelect.empty();
            entries.forEach(e => $entrySelect.append(`<option value="${e.uid}">${escapeHtml(e.title)}</option>`));
            await suggestPrefixNumber($box);
        } catch (e) {
            $entrySelect.empty().append('<option value="" disabled selected>Ошибка загрузки</option>');
        }
    });

    $out.find(".chunk-prefix-num").on("input", function() {
        $(this).data("autoNumber", false);
    });

    $out.find(".chunk-use-prefix-cb, .chunk-prefix-type").on("change", async function() {
        const $box = $(this).closest(".chr-chunk-box");
        if ($box.find(".chunk-use-prefix-cb").is(":checked")) {
            await suggestPrefixNumber($box);
        }
    });

    $out.find(".chunk-merge-up").on("click", function() {
        const $currentBox = $(this).closest(".chr-chunk-box");
        const $prevBox = $currentBox.prev(".chr-chunk-box");
        if ($prevBox.length) {
            const currentText = $currentBox.find(".chunk-text").val();
            const prevText = $prevBox.find(".chunk-text").val();
            $prevBox.find(".chunk-text").val(prevText + "\n\n" + currentText);
            
            const currentKeys = $currentBox.find(".chunk-keys").val();
            if (currentKeys) {
                const prevKeys = $prevBox.find(".chunk-keys").val();
                $prevBox.find(".chunk-keys").val(prevKeys ? prevKeys + ", " + currentKeys : currentKeys);
            }
            $currentBox.remove();
        }
    });

    $out.find(".chunk-save-btn").on("click", async function() {
        const $box = $(this).closest(".chr-chunk-box");
        const lb = $box.find(".chunk-lorebook-select").val();
        const text = $box.find(".chunk-text").val().trim();
        const isNew = $box.find(".chunk-target-radio:checked").val() === "new";
        const $status = $box.find(".chunk-status");

        if (!lb) { $status.text("Ошибка: Выберите лорбук!").addClass("chr-status-error"); return; }
        if (!text) { $status.text("Ошибка: Текст пустой!").addClass("chr-status-error"); return; }

        const settings = getSettings().chronicle;
        const btn = $(this);
        btn.prop("disabled", true);
        $status.text("Сохранение...").removeClass("chr-status-error chr-status-success");

        try {
            if (isNew) {
                let title = $box.find(".chunk-title").val().trim();
                if (!title) { throw new Error("Укажите название записи!"); }
                const keys = $box.find(".chunk-keys").val().split(',').map(k => k.trim()).filter(k => k);
                const status = $box.find(".chunk-status-select").val() || settings.status;
                const uniqueTitle = $box.find(".chunk-lorebook-select").data("staticTitle") === true;

                if ($box.find(".chunk-use-prefix-cb").is(":checked")) {
                    const type = $box.find(".chunk-prefix-type").val();
                    const $prefixNumber = $box.find(".chunk-prefix-num");
                    const num = parseInt($prefixNumber.val(), 10);
                    if (!Number.isInteger(num) || num < 1) throw new Error("Укажите корректный номер префикса!");
                    const saved = await createEntryWithResolvedTitle(lb, title, text, {
                        position: settings.position,
                        status,
                        keys,
                        uniqueTitle,
                        prefixType: type,
                        prefixNumber: $prefixNumber.data("autoNumber") ? null : num,
                    });
                    $prefixNumber.val(saved.prefixNumber);
                } else {
                    await createEntryWithResolvedTitle(lb, title, text, { position: settings.position, status, keys, uniqueTitle });
                }
            } else {
                const uid = $box.find(".chunk-entry-select").val();
                const mode = $box.find(".chunk-mode-select").val();
                if (uid === null) { throw new Error("Выберите запись для перезаписи!"); }
                
                if (mode === "replace") await replaceEntry(lb, uid, text);
                else await appendToEntry(lb, uid, text);
            }
            
            $status.text("Успешно сохранено!").removeClass("chr-status-error").addClass("chr-status-success");
            btn.text("Готово").removeClass("chr-success-button");
            $out.find(".chunk-lorebook-select").trigger("change");
            
        } catch (e) {
            $status.text("Ошибка: " + e.message).removeClass("chr-status-success").addClass("chr-status-error");
            btn.prop("disabled", false);
        }
    });

    $(container).find("#chr-multi-results-section").prop("hidden", false);
    // Bind change handlers before selecting a default lorebook.
    $out.find(".chunk-lorebook-select").each(function() {
        const $select = $(this);
        const preset = getPreset($select.data("presetId"));
        const lorebook = getPresetSaveConfig(preset, getSettings().chronicle).lorebook || defaultLb;
        if (lorebook) $select.val(lorebook).trigger("change");
    });
}

async function suggestPrefixNumber($box) {
    const lorebookName = $box.find(".chunk-lorebook-select").val();
    if (!lorebookName || !$box.find(".chunk-use-prefix-cb").is(":checked")) return;

    const $prefixNumber = $box.find(".chunk-prefix-num");
    const prefixType = $box.find(".chunk-prefix-type").val();
    $prefixNumber.prop("disabled", true);
    try {
        $prefixNumber.val(await getNextPrefixNumber(lorebookName, prefixType)).data("autoNumber", true);
    } finally {
        $prefixNumber.prop("disabled", false);
    }
}
