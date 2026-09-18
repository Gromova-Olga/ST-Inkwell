import { eventSource, event_types, getContext } from "../../core/stApi.js";
import { ConnectionProfileApi } from "../../core/connectionProfileApi.js";
import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { escapeHtml } from "../../shared/utils.js";
import { openSimpleModal } from "../../shared/components/simpleModal.js";
import { t } from "../../core/i18n.js";
import { getLastResolverResult, getResolverConfig, saveChatResolverOverride } from "./suppression.js";
import { buildLoreTree, getLoreTreeWithCurrentStatus } from "./treeService.js";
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

function openLastResultModal() {
    const results = getLastResolverResult();
    const bodyHtml = results.length
        ? `<div class="alr-last-results">${results.map((result) => `
            <article class="alr-last-result-item">
                <strong><i class="fa-solid fa-check" aria-hidden="true"></i> ${escapeHtml(result.lorebook)}</strong>
                <div>${escapeHtml(result.title || `UID: ${result.uid}`)}</div>
                ${result.summary ? `<div class="alr-last-result-summary">${escapeHtml(result.summary)}</div>` : ""}
                <div class="alr-last-result-meta">UID: ${escapeHtml(String(result.uid))}</div>
            </article>`).join("")}</div>`
        : `<p class="alr-empty-message">Нет данных о последнем запуске Resolver.</p>`;

    openSimpleModal({
        id: "alr-last-result-modal",
        headerHtml: `<strong>AI Lorebook Resolver: Последний результат</strong><button id="alr-last-result-close" class="stt-icon-btn" type="button" aria-label="${t("common.close")}"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>`,
        bodyHtml,
        onOpen: (modal) => modal.find("#alr-last-result-close").on("click", (event) => {
            event.preventDefault();
            modal.remove();
        }),
    });
}

function openGenerationSettingsModal(container) {
    const global = getSettings().aiLorebookResolver;
    const profiles = ConnectionProfileApi.listProfiles();

    openSimpleModal({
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

eventSource.on(event_types.CHAT_CHANGED, () => {
    for (const container of mountedContainers) void render(container);
});
