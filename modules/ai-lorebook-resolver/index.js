import { eventSource, event_types, getContext } from "../../core/stApi.js";
import { ConnectionProfileApi } from "../../core/connectionProfileApi.js";
import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { escapeHtml } from "../../shared/utils.js";
import { openSimpleModal } from "../../shared/components/simpleModal.js";
import { t } from "../../core/i18n.js";
import { getLastResolverResult, getResolverConfig, saveChatResolverOverride } from "./suppression.js";
import { buildLoreTree, getLoreTree, getLoreTreeWithCurrentStatus, importLoreTree, incrementalUpdateLoreTree } from "./treeService.js";
import { renderTreeVisualizer } from "./treeVisualizer.js";
import { getTreeStatistics } from "./treeVisualizerCore.js";

const mountedContainers = new Set();
let renderVersion = 0;

function integerValue(value, fallback, minimum = 0) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) && parsed >= minimum ? parsed : fallback;
}

function decimalValue(value, fallback, minimum = 0, maximum = 2) {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}

function timeoutValue(value, fallback) {
    return Math.max(1000, integerValue(value, fallback, 1000));
}

function getLorebookNames() {
    const context = getContext();
    if (typeof context.getWorldInfoNames === "function") return context.getWorldInfoNames();
    return $("#world_editor_select option").map((_, option) => $(option).text()).get().filter(Boolean);
}

function profileOptions(profiles, selected) {
    return `<option value="">${t("resolver.select_profile")}</option>${profiles.map((profile) => `<option value="${escapeHtml(profile.name)}" ${selected === profile.name ? "selected" : ""}>${escapeHtml(profile.name)}</option>`).join("")}`;
}

function selectedLorebooks(container) {
    return $(container).find("#alr-books input:checked").map((_, input) => $(input).val()).get();
}

function sameLorebooks(first, second) {
    return first.length === second.length && first.every((name) => second.includes(name));
}

function exportLoreTree(container) {
    const selected = selectedLorebooks(container);
    const tree = selected.length ? getLoreTree(selected) : null;
    if (!tree || (tree.status !== "ready" && tree.status !== "stale")) {
        toastr.warning(t("resolver.tree_export_unavailable"), "AI Lorebook Resolver");
        return;
    }
    const key = selected.slice().sort().join("-").replace(/[^a-z0-9_-]+/gi, "_").slice(0, 80) || "tree";
    const date = new Date().toISOString().slice(0, 10);
    const url = URL.createObjectURL(new Blob([JSON.stringify(tree, null, 2)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `lore-tree-${key}-${date}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    // Keep the blob alive until the browser has started its download.
    setTimeout(() => URL.revokeObjectURL(url), 0);
    toastr.success(t("resolver.tree_exported"), "AI Lorebook Resolver");
}

async function importLoreTreeFile(container, file) {
    const selected = selectedLorebooks(container);
    if (selected.length === 0) {
        toastr.warning(t("resolver.select_books_first"), "AI Lorebook Resolver");
        return;
    }
    let imported;
    try {
        imported = JSON.parse(await file.text());
    } catch {
        toastr.error(t("resolver.tree_import_invalid"), "AI Lorebook Resolver");
        return;
    }
    const importedBooks = Array.isArray(imported?.lorebooks) ? imported.lorebooks.filter((name) => typeof name === "string") : [];
    if (!sameLorebooks(importedBooks, selected) && !confirm(t("resolver.tree_import_confirm").replace("{imported}", importedBooks.join(", ") || "-").replace("{current}", selected.join(", ")))) return;
    try {
        const tree = await importLoreTree({ tree: imported, lorebooks: selected });
        await render(container);
        toastr.success(t("resolver.tree_imported").replace("{nodes}", tree.nodeCount).replace("{references}", tree.coveredEntryCount), "AI Lorebook Resolver");
    } catch (error) {
        toastr.error(error.message === "invalid_tree_import" ? t("resolver.tree_import_invalid") : t("resolver.tree_import_failed"), "AI Lorebook Resolver");
    }
}

function openLastResultModal() {
    const results = getLastResolverResult();
    const bodyHtml = results.length
        ? `<div class="alr-last-results">${results.map((result) => `
            <article class="alr-last-result-item">
                <strong><i class="fa-solid fa-check" aria-hidden="true"></i> ${escapeHtml(result.lorebook)} ${result.role === "plot_push" ? '<span class="alr-result-role alr-result-role--plot-push">Сюжет</span>' : '<span class="alr-result-role">Контекст</span>'}</strong>
                <div>${escapeHtml(result.title || `UID: ${result.uid}`)}</div>
                ${result.summary ? `<div class="alr-last-result-summary">${escapeHtml(result.summary)}</div>` : ""}
                <div class="alr-last-result-meta">UID: ${escapeHtml(String(result.uid))}</div>
            </article>`).join("")}</div>`
        : `<p class="alr-empty-message">Нет данных о последнем запуске Resolver.</p>`;

    openSimpleModal({
        moduleId: "ai-lorebook-resolver",
        id: "alr-last-result-modal",
        headerHtml: `<strong>AI Lorebook Resolver: Последний результат</strong><button id="alr-last-result-close" class="stt-icon-btn" type="button" aria-label="${t("common.close")}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`,
        bodyHtml,
        onOpen: (modal) => modal.find("#alr-last-result-close").on("click", (event) => {
            event.preventDefault();
            modal.remove();
        }),
    });
}

function openConnectionTestModal() {
    let controller = null;
    openSimpleModal({
        moduleId: "ai-lorebook-resolver",
        id: "alr-connection-test-modal",
        headerHtml: `<strong>${t("resolver.test_connection")}</strong><button id="alr-test-close" class="stt-icon-btn" type="button" aria-label="${t("common.close")}">✕</button>`,
        bodyHtml: `<p>${t("resolver.test_hint")}</p><div class="alr-panel-actions"><button data-alr-test="resolver" class="menu_button" type="button">${t("resolver.test_resolver")}</button><button data-alr-test="indexer" class="menu_button" type="button">${t("resolver.test_indexer")}</button><button id="alr-test-cancel" class="menu_button" type="button" disabled>${t("resolver.test_cancel")}</button></div><pre id="alr-test-result" role="status" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre>`,
        onOpen: (modal) => {
            modal.find("#alr-test-close").on("click", () => { controller?.abort(); modal.remove(); });
            modal.find("#alr-test-cancel").on("click", () => controller?.abort());
            modal.find("[data-alr-test]").on("click", async function () {
                if (controller) return;
                const source = this.dataset.alrTest;
                const config = getSettings().aiLorebookResolver;
                const profileName = source === "indexer" ? config.indexerProfile : config.resolverProfile;
                const result = modal.find("#alr-test-result");
                if (!profileName) { result.text(t("resolver.test_missing_profile")); return; }
                controller = new AbortController();
                const timeout = setTimeout(() => controller?.abort(), timeoutValue(source === "indexer" ? config.indexerTimeoutMs : config.timeoutMs, 30000));
                modal.find("[data-alr-test]").prop("disabled", true);
                modal.find("#alr-test-cancel").prop("disabled", false);
                result.text(`${source}: ${profileName}\n${t("resolver.test_running")}`).removeClass("alr-status-error");
                try {
                    const text = await ConnectionProfileApi.testConnection({ profileName, source, signal: controller.signal });
                    result.text(`${source}: ${profileName}\n${t("resolver.test_success")}\n${text}`);
                } catch (error) {
                    const message = error.name === "AbortError" ? t("resolver.test_aborted") : error.message;
                    result.text(`${source}: ${profileName}\n${message}`).addClass("alr-status-error");
                } finally {
                    clearTimeout(timeout);
                    controller = null;
                    modal.find("[data-alr-test]").prop("disabled", false);
                    modal.find("#alr-test-cancel").prop("disabled", true);
                }
            });
        },
    });
}

function openGenerationSettingsModal(container) {
    const global = getSettings().aiLorebookResolver;
    const profiles = ConnectionProfileApi.listProfiles();

    openSimpleModal({
        moduleId: "ai-lorebook-resolver",
        id: "alr-generation-settings-modal",
        headerHtml: `<strong>Настройки генерации</strong><button id="alr-settings-close" class="stt-icon-btn" type="button" aria-label="${t("common.close")}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`,
        bodyHtml: `
            <div class="alr-settings-form">
                <section class="alr-settings-section">
                    <h3>Подключения и режим</h3>
                    <label>${t("resolver.profile")}<select id="alr-settings-profile">${profileOptions(profiles, global.resolverProfile)}</select></label>
                    <label>${t("resolver.indexer_profile")}<select id="alr-settings-indexer-profile">${profileOptions(profiles, global.indexerProfile)}</select></label>
                    <label>${t("resolver.mode")}<select id="alr-settings-mode"><option value="fullEntries" ${global.mode === "fullEntries" ? "selected" : ""}>${t("resolver.mode_full")}</option><option value="loreTree" ${global.mode === "loreTree" ? "selected" : ""}>${t("resolver.mode_tree")}</option></select></label>
                </section>
                <section class="alr-settings-section">
                    <h3>Параметры Resolver</h3>
                    <div class="alr-settings-grid">
                        <label>${t("resolver.context_messages")}<input id="alr-settings-context" type="number" min="1" max="200" value="${global.contextMessages}"></label>
                        <label>${t("resolver.max_entries")}<input id="alr-settings-max" type="number" min="1" max="100" value="${global.maxSelectedEntries}"></label>
                        <label>${t("resolver.timeout")}<input id="alr-settings-timeout" type="number" min="1000" step="1000" value="${global.timeoutMs}"></label>
                        <label>${t("resolver.temperature")}<input id="alr-settings-resolver-temperature" type="number" min="0" max="2" step="0.1" value="${global.resolverTemperature}"></label>
                        <label>${t("resolver.max_output_tokens")}<input id="alr-settings-resolver-tokens" type="number" min="1" step="1" value="${global.resolverMaxTokens}"></label>
                    </div>
                    <label>Пользовательские инструкции для отбора записей<textarea id="alr-settings-custom-resolver-instructions" rows="4" placeholder="Например: не пропускай персонажей, которые уже присутствуют в сцене, если есть их запись">${escapeHtml(global.customResolverInstructions)}</textarea></label>
                </section>
                <section class="alr-settings-section">
                    <h3>Сюжетный движок</h3>
                    <label class="alr-enable-row"><input id="alr-settings-story-engine-enabled" type="checkbox" ${global.storyEngine.enabled ? "checked" : ""}><span>Включить</span></label>
                    <div class="alr-settings-grid">
                        <label>Макс. записей за раз<input id="alr-settings-story-engine-max" type="number" min="1" max="3" value="${global.storyEngine.maxPlotPushEntries}"></label>
                        <label>Мин. промежуток между срабатываниями (сообщений)<input id="alr-settings-story-engine-gap" type="number" min="0" value="${global.storyEngine.gapMessages}"></label>
                    </div>
                    <label>Пользовательские инструкции для сюжетного движка<textarea id="alr-settings-custom-story-engine-instructions" rows="4" placeholder="Например: предлагай незакрытые линии, которые давно не всплывали, но сейчас уместны">${escapeHtml(global.customStoryEngineInstructions)}</textarea></label>
                </section>
                <section class="alr-settings-section">
                    <h3>Параметры Indexer</h3>
                    <div class="alr-settings-grid">
                        <label>${t("resolver.timeout")}<input id="alr-settings-indexer-timeout" type="number" min="1000" step="1000" value="${global.indexerTimeoutMs}"></label>
                        <label>${t("resolver.temperature")}<input id="alr-settings-indexer-temperature" type="number" min="0" max="2" step="0.1" value="${global.indexerTemperature}"></label>
                        <label>${t("resolver.max_output_tokens")}<input id="alr-settings-indexer-tokens" type="number" min="1" step="1" value="${global.indexerMaxTokens}"></label>
                    </div>
                </section>
                <section class="alr-settings-section">
                    <h3>${t("resolver.placement")}</h3>
                    <div class="alr-settings-grid">
                        <label>${t("resolver.placement")}<select id="alr-settings-position"><option value="0" ${global.placement.position === 0 ? "selected" : ""}>${t("resolver.in_prompt")}</option><option value="1" ${global.placement.position === 1 ? "selected" : ""}>${t("resolver.in_chat")}</option></select></label>
                        <label>${t("resolver.depth")}<input id="alr-settings-depth" type="number" min="0" value="${global.placement.depth}"></label>
                        <label>${t("resolver.role")}<select id="alr-settings-role"><option value="0" ${global.placement.role === 0 ? "selected" : ""}>${t("resolver.role_system")}</option><option value="1" ${global.placement.role === 1 ? "selected" : ""}>${t("resolver.role_user")}</option><option value="2" ${global.placement.role === 2 ? "selected" : ""}>${t("resolver.role_assistant")}</option></select></label>
                    </div>
                </section>
            </div>`,
        footerHtml: `<button id="alr-settings-save" class="menu_button" type="button">${t("resolver.save")}</button>`,
        onOpen: (modal) => {
            modal.find("#alr-settings-close").on("click", (event) => {
                event.preventDefault();
                modal.remove();
            });
            modal.find("#alr-settings-save").on("click", (event) => {
                event.preventDefault();
                const settings = getSettings().aiLorebookResolver;
                settings.resolverProfile = modal.find("#alr-settings-profile").val();
                settings.indexerProfile = modal.find("#alr-settings-indexer-profile").val();
                settings.mode = modal.find("#alr-settings-mode").val();
                settings.contextMessages = integerValue(modal.find("#alr-settings-context").val(), 30, 1);
                settings.maxSelectedEntries = integerValue(modal.find("#alr-settings-max").val(), 12, 1);
                settings.timeoutMs = timeoutValue(modal.find("#alr-settings-timeout").val(), 15000);
                settings.resolverTemperature = decimalValue(modal.find("#alr-settings-resolver-temperature").val(), 0);
                settings.resolverMaxTokens = integerValue(modal.find("#alr-settings-resolver-tokens").val(), 600, 1);
                settings.customResolverInstructions = String(modal.find("#alr-settings-custom-resolver-instructions").val() || "").trim();
                settings.storyEngine.enabled = modal.find("#alr-settings-story-engine-enabled").is(":checked");
                settings.storyEngine.maxPlotPushEntries = Math.min(3, integerValue(modal.find("#alr-settings-story-engine-max").val(), 2, 1));
                settings.storyEngine.gapMessages = integerValue(modal.find("#alr-settings-story-engine-gap").val(), 5, 0);
                settings.customStoryEngineInstructions = String(modal.find("#alr-settings-custom-story-engine-instructions").val() || "").trim();
                settings.indexerTimeoutMs = timeoutValue(modal.find("#alr-settings-indexer-timeout").val(), 30000);
                settings.indexerTemperature = decimalValue(modal.find("#alr-settings-indexer-temperature").val(), 0.2);
                settings.indexerMaxTokens = integerValue(modal.find("#alr-settings-indexer-tokens").val(), 1800, 1);
                settings.placement.position = integerValue(modal.find("#alr-settings-position").val(), 0, 0);
                settings.placement.depth = integerValue(modal.find("#alr-settings-depth").val(), 0, 0);
                settings.placement.role = integerValue(modal.find("#alr-settings-role").val(), 0, 0);
                saveSettings();
                modal.remove();
                void render(container);
            });
        },
    });
}

function saveChatSettings(container) {
    try {
        saveChatResolverOverride({
            enabled: $(container).find("#alr-enabled").is(":checked"),
            managedLorebooks: $(container).find("#alr-books input:checked").map((_, input) => $(input).val()).get(),
        });
        $(container).find("#alr-status").text(t("resolver.saved")).removeClass("alr-status-error");
        return true;
    } catch (error) {
        $(container).find("#alr-status").text(error.message).addClass("alr-status-error");
        return false;
    }
}

async function render(container) {
    const version = ++renderVersion;
    const effective = getResolverConfig();
    const books = getLorebookNames();
    const selectedBooks = new Set(effective.managedLorebooks || []);
    const tree = selectedBooks.size ? await getLoreTreeWithCurrentStatus([...selectedBooks]) : null;
    if (version !== renderVersion) return;
    const treeStatus = tree?.status || "missing";
    const treeStatistics = getTreeStatistics(tree);
    const treeError = tree?.error ? t(`resolver.error_${tree.error}`) : "";

    $(container).html(`
        <div class="alr-panel">
            <header class="alr-intro">
                <p>${t("resolver.description")}</p>
                <button id="alr-open-settings" class="menu_button" type="button"><i class="fa-solid fa-gear" aria-hidden="true"></i> Настройки генерации</button>
            </header>
            <section class="alr-chat-settings">
                <label class="alr-enable-row"><input id="alr-enabled" type="checkbox" ${effective.enabled ? "checked" : ""}><span>${t("resolver.enable")}</span></label>
                <div class="alr-section-heading"><h2>${t("resolver.managed_books")}</h2><span>${selectedBooks.size}</span></div>
                <div id="alr-books" class="alr-books-list">
                    ${books.length ? books.map((name) => `<label class="alr-book-row"><input type="checkbox" value="${escapeHtml(name)}" ${selectedBooks.has(name) ? "checked" : ""}><span>${escapeHtml(name)}</span></label>`).join("") : `<span class="alr-empty-message">${t("resolver.no_books")}</span>`}
                </div>
            </section>
            <section class="alr-tree-section">
                <div class="alr-section-heading"><h2>${t("resolver.tree_status")}</h2><span class="alr-tree-status alr-tree-status--${treeStatus}">${escapeHtml(t(`resolver.status_${treeStatus}`))}</span></div>
                <div class="alr-tree-status-details">
                    ${tree ? `<span>${t("resolver.source_entries")}: ${treeStatistics.sourceEntryCount}</span><span>${t("resolver.covered_entries")}: ${treeStatistics.coveredEntryCount}</span><span>${t("resolver.tree_nodes")}: ${treeStatistics.nodeCount}</span><span>${t("resolver.indexed_at")}: ${tree.indexedAt ? new Date(tree.indexedAt).toLocaleString() : ""}</span>` : ""}
                    ${tree?.status === "stale" ? `<span>${t("resolver.tree_stale_hint")}</span>` : ""}
                    ${treeError ? `<span>${escapeHtml(treeError)}</span>` : ""}
                    ${tree?.lastBuildError ? `<span>${t(`resolver.error_${tree.lastBuildError}`)}</span>` : ""}
                </div>
                <div id="alr-tree-visualizer"></div>
            </section>
            <footer class="alr-panel-actions">
                <button id="alr-build-tree" class="menu_button" type="button"><i class="fa-solid fa-diagram-project" aria-hidden="true"></i> ${tree ? t("resolver.rebuild_tree") : t("resolver.build_tree")}</button>
                ${tree?.status === "ready" || tree?.status === "stale" ? `<button id="alr-update-tree" class="menu_button" type="button"><i class="fa-solid fa-arrows-rotate" aria-hidden="true"></i> Обновить дерево (инкрементально)</button>` : ""}
                <button id="alr-test-connection" class="menu_button" type="button"><i class="fa-solid fa-plug" aria-hidden="true"></i> ${t("resolver.test_connection")}</button>
                <button id="alr-export-tree" class="menu_button" type="button"><i class="fa-solid fa-file-export" aria-hidden="true"></i> ${t("resolver.export_tree")}</button>
                <button id="alr-import-tree" class="menu_button" type="button"><i class="fa-solid fa-file-import" aria-hidden="true"></i> ${t("resolver.import_tree")}</button>
                <input id="alr-import-tree-file" type="file" accept=".json,application/json" style="display:none">
                <button id="alr-last-result" class="menu_button" type="button"><i class="fa-solid fa-list-check" aria-hidden="true"></i> Последний результат</button>
                <span id="alr-status" role="status"></span>
            </footer>
        </div>
    `);

    $(container).find("#alr-open-settings").on("click", (event) => {
        event.preventDefault();
        openGenerationSettingsModal(container);
    });
    $(container).find("#alr-enabled, #alr-books input").on("change", () => saveChatSettings(container));
    $(container).find("#alr-test-connection").on("click", () => openConnectionTestModal());
    $(container).find("#alr-export-tree").on("click", () => exportLoreTree(container));
    $(container).find("#alr-import-tree").on("click", () => $(container).find("#alr-import-tree-file").trigger("click"));
    $(container).find("#alr-import-tree-file").on("change", function () {
        const file = this.files?.[0];
        this.value = "";
        if (file) void importLoreTreeFile(container, file);
    });
    $(container).find("#alr-build-tree").on("click", async (event) => {
        event.preventDefault();
        const status = $(container).find("#alr-status");
        const selected = $(container).find("#alr-books input:checked").map((_, input) => $(input).val()).get();
        if (selected.length === 0) {
            status.text(t("resolver.select_books_first")).addClass("alr-status-error");
            return;
        }
        status.text(t("resolver.building")).removeClass("alr-status-error");
        try {
            const built = await buildLoreTree({ lorebooks: selected });
            status.text(built ? t("resolver.tree_ready") : t("resolver.tree_build_failed"));
        } catch (error) {
            status.text(t(`resolver.error_${error.message}`) || t("resolver.tree_build_failed")).addClass("alr-status-error");
        }
        await render(container);
    });
    $(container).find("#alr-update-tree").on("click", async (event) => {
        event.preventDefault();
        const status = $(container).find("#alr-status");
        const selected = $(container).find("#alr-books input:checked").map((_, input) => $(input).val()).get();
        if (selected.length === 0) {
            status.text(t("resolver.select_books_first")).addClass("alr-status-error");
            return;
        }
        status.text(t("resolver.building")).removeClass("alr-status-error");
        try {
            const updated = await incrementalUpdateLoreTree({ lorebooks: selected });
            status.text(updated ? t("resolver.tree_ready") : t("resolver.tree_build_failed"));
        } catch (error) {
            status.text(t(`resolver.error_${error.message}`) || t("resolver.tree_build_failed")).addClass("alr-status-error");
        }
        await render(container);
    });
    $(container).find("#alr-last-result").on("click", (event) => {
        event.preventDefault();
        openLastResultModal();
    });
    renderTreeVisualizer($(container).find("#alr-tree-visualizer"), tree);
}

export function mount(container) {
    mountedContainers.add(container);
    void render(container);
}

export function onShow(container) {
    void render(container);
}

export function unmount(container) { mountedContainers.delete(container); }

eventSource.on(event_types.CHAT_CHANGED, () => {
    for (const container of mountedContainers) void render(container);
});
