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

function getLorebookNames() {
    const context = getContext();
    if (typeof context.getWorldInfoNames === "function") return context.getWorldInfoNames();
    return $("#world_editor_select option").map((_, option) => $(option).text()).get().filter(Boolean);
}

function openLastResultModal() {
    const results = getLastResolverResult();
    const bodyHtml = results.length
        ? results.map((result) => `
            <div style="padding:8px 0; border-bottom:1px solid var(--SmartThemeBorderColor);">
                <strong><i class="fa-solid fa-check" style="color:#6abf69;"></i> ${escapeHtml(result.lorebook)}</strong>
                <div>${escapeHtml(result.title || `UID: ${result.uid}`)}</div>
                ${result.summary ? `<div style="opacity:.8; margin-top:4px;">${escapeHtml(result.summary)}</div>` : ""}
                <div style="opacity:.65; margin-top:4px;">UID: ${escapeHtml(String(result.uid))}</div>
            </div>`).join("")
        : `<p style="margin:0; opacity:.75;">Нет данных о последнем запуске Resolver.</p>`;

    openSimpleModal({
        id: "alr-last-result-modal",
        headerHtml: `<strong>AI Lorebook Resolver: Последний результат</strong><i id="alr-last-result-close" class="fa-solid fa-xmark interactable" style="margin-left:auto;"></i>`,
        bodyHtml,
        onOpen: (modal) => modal.find("#alr-last-result-close").on("click", () => modal.remove()),
    });
}

async function render(container) {
    const version = ++renderVersion;
    const global = getSettings().aiLorebookResolver;
    const effective = getResolverConfig();
    const books = getLorebookNames();
    const profiles = ConnectionProfileApi.listProfiles();
    const selectedBooks = new Set(effective.managedLorebooks || []);
    const tree = selectedBooks.size ? await getLoreTreeWithCurrentStatus([...selectedBooks]) : null;
    if (version !== renderVersion) return;
    const treeStatus = tree?.status || "missing";
    const treeStatistics = getTreeStatistics(tree);
    const treeError = tree?.error ? t(`resolver.error_${tree.error}`) : "";

    $(container).html(`
        <div class="stt-panel">
            <p style="margin-top:0; opacity:.8;">${t("resolver.description")}</p>
            <label style="display:flex; gap:8px; align-items:center; margin-bottom:10px;">
                <input id="alr-enabled" type="checkbox" ${effective.enabled ? "checked" : ""}>
                ${t("resolver.enable")}
            </label>
            <label style="display:block; margin-bottom:10px;">${t("resolver.profile")}
                <select id="alr-profile" style="width:100%;"><option value="">${t("resolver.select_profile")}</option>${profiles.map((profile) => `<option value="${escapeHtml(profile.name)}" ${global.resolverProfile === profile.name ? "selected" : ""}>${escapeHtml(profile.name)}</option>`).join("")}</select>
            </label>
            <label style="display:block; margin-bottom:10px;">${t("resolver.mode")}
                <select id="alr-mode" style="width:100%;"><option value="fullEntries" ${global.mode === "fullEntries" ? "selected" : ""}>${t("resolver.mode_full")}</option><option value="loreTree" ${global.mode === "loreTree" ? "selected" : ""}>${t("resolver.mode_tree")}</option></select>
            </label>
            <label style="display:block; margin-bottom:10px;">${t("resolver.indexer_profile")}
                <select id="alr-indexer-profile" style="width:100%;"><option value="">${t("resolver.select_profile")}</option>${profiles.map((profile) => `<option value="${escapeHtml(profile.name)}" ${global.indexerProfile === profile.name ? "selected" : ""}>${escapeHtml(profile.name)}</option>`).join("")}</select>
            </label>
            <div style="display:flex; gap:8px; margin-bottom:10px;">
                <label style="flex:1;">${t("resolver.context_messages")}<input id="alr-context" type="number" min="1" max="200" value="${global.contextMessages}" style="width:100%;"></label>
                <label style="flex:1;">${t("resolver.max_entries")}<input id="alr-max" type="number" min="1" max="100" value="${global.maxSelectedEntries}" style="width:100%;"></label>
                <label style="flex:1;">${t("resolver.timeout")}<input id="alr-timeout" type="number" min="1000" step="1000" value="${global.timeoutMs}" style="width:100%;"></label>
            </div>
            <div style="display:flex; gap:8px; margin-bottom:10px;">
                <label style="flex:1;">${t("resolver.resolver_controls")}: ${t("resolver.temperature")}<input id="alr-resolver-temperature" type="number" min="0" max="2" step="0.1" value="${global.resolverTemperature}" style="width:100%;"></label>
                <label style="flex:1;">${t("resolver.resolver_controls")}: ${t("resolver.max_output_tokens")}<input id="alr-resolver-tokens" type="number" min="1" step="1" value="${global.resolverMaxTokens}" style="width:100%;"></label>
                <label style="flex:1;">${t("resolver.indexer_controls")}: ${t("resolver.temperature")}<input id="alr-indexer-temperature" type="number" min="0" max="2" step="0.1" value="${global.indexerTemperature}" style="width:100%;"></label>
                <label style="flex:1;">${t("resolver.indexer_controls")}: ${t("resolver.max_output_tokens")}<input id="alr-indexer-tokens" type="number" min="1" step="1" value="${global.indexerMaxTokens}" style="width:100%;"></label>
            </div>
            <div style="display:flex; gap:8px; margin-bottom:10px;">
                <label style="flex:1;">${t("resolver.placement")}<select id="alr-position" style="width:100%;"><option value="0" ${global.placement.position === 0 ? "selected" : ""}>${t("resolver.in_prompt")}</option><option value="1" ${global.placement.position === 1 ? "selected" : ""}>${t("resolver.in_chat")}</option></select></label>
                <label style="flex:1;">${t("resolver.depth")}<input id="alr-depth" type="number" min="0" value="${global.placement.depth}" style="width:100%;"></label>
                <label style="flex:1;">${t("resolver.role")}<select id="alr-role" style="width:100%;"><option value="0" ${global.placement.role === 0 ? "selected" : ""}>${t("resolver.role_system")}</option><option value="1" ${global.placement.role === 1 ? "selected" : ""}>${t("resolver.role_user")}</option><option value="2" ${global.placement.role === 2 ? "selected" : ""}>${t("resolver.role_assistant")}</option></select></label>
            </div>
            <label style="display:block; margin-bottom:6px;">${t("resolver.managed_books")}</label>
            <div id="alr-books" style="max-height:180px; overflow:auto; border:1px solid var(--SmartThemeBorderColor); border-radius:5px; padding:8px; margin-bottom:10px;">
                ${books.length ? books.map((name) => `<label style="display:block; margin:4px 0;"><input type="checkbox" value="${escapeHtml(name)}" ${selectedBooks.has(name) ? "checked" : ""}> ${escapeHtml(name)}</label>`).join("") : `<span style="opacity:.7">${t("resolver.no_books")}</span>`}
            </div>
            <div style="margin-bottom:10px; padding:8px; border:1px solid var(--SmartThemeBorderColor); border-radius:5px;">
                <strong>${t("resolver.tree_status")}:</strong> ${escapeHtml(t(`resolver.status_${treeStatus}`))}${tree ? ` | ${t("resolver.source_entries")}: ${treeStatistics.sourceEntryCount} | ${t("resolver.covered_entries")}: ${treeStatistics.coveredEntryCount} | ${t("resolver.tree_nodes")}: ${treeStatistics.nodeCount} | ${t("resolver.indexed_at")}: ${tree.indexedAt ? new Date(tree.indexedAt).toLocaleString() : ""}` : ""}${tree?.status === "stale" ? ` | ${t("resolver.tree_stale_hint")}` : ""}${treeError ? ` | ${escapeHtml(treeError)}` : ""}${tree?.lastBuildError ? ` | ${t(`resolver.error_${tree.lastBuildError}`)}` : ""}
            </div>
            <div id="alr-tree-visualizer"></div>
            <div style="display:flex; gap:8px;">
                <button id="alr-save" class="menu_button">${t("resolver.save")}</button>
                <button id="alr-build-tree" class="menu_button">${tree ? t("resolver.rebuild_tree") : t("resolver.build_tree")}</button>
                <button id="alr-last-result" class="menu_button">Последний результат</button>
                <span id="alr-status" style="align-self:center;"></span>
            </div>
        </div>
    `);

    $(container).find("#alr-save").on("click", () => {
        global.resolverProfile = $(container).find("#alr-profile").val();
        global.indexerProfile = $(container).find("#alr-indexer-profile").val();
        global.mode = $(container).find("#alr-mode").val();
        global.contextMessages = Math.max(1, Number($(container).find("#alr-context").val()) || 30);
        global.maxSelectedEntries = Math.max(1, Number($(container).find("#alr-max").val()) || 12);
        global.timeoutMs = Math.max(1000, Number($(container).find("#alr-timeout").val()) || 15000);
        global.resolverTemperature = Number($(container).find("#alr-resolver-temperature").val());
        global.resolverMaxTokens = Number($(container).find("#alr-resolver-tokens").val());
        global.indexerTemperature = Number($(container).find("#alr-indexer-temperature").val());
        global.indexerMaxTokens = Number($(container).find("#alr-indexer-tokens").val());
        global.placement.position = Number($(container).find("#alr-position").val());
        global.placement.depth = Math.max(0, Number($(container).find("#alr-depth").val()) || 0);
        global.placement.role = Number($(container).find("#alr-role").val());
        saveSettings();
        try {
            saveChatResolverOverride({
                enabled: $(container).find("#alr-enabled").is(":checked"),
                managedLorebooks: $(container).find("#alr-books input:checked").map((_, input) => $(input).val()).get(),
            });
            $(container).find("#alr-status").text(t("resolver.saved"));
        } catch (error) {
            $(container).find("#alr-status").text(error.message).css("color", "#e06c75");
        }
    });

    $(container).find("#alr-build-tree").on("click", async () => {
        const status = $(container).find("#alr-status");
        const selected = $(container).find("#alr-books input:checked").map((_, input) => $(input).val()).get();
        if (selected.length === 0) {
            status.text(t("resolver.select_books_first")).css("color", "#e06c75");
            return;
        }
        global.indexerProfile = $(container).find("#alr-indexer-profile").val();
        saveSettings();
        status.text(t("resolver.building")).css("color", "inherit");
        try {
            const built = await buildLoreTree({ lorebooks: selected });
            status.text(built ? t("resolver.tree_ready") : t("resolver.tree_build_failed"));
        } catch (error) {
            status.text(t(`resolver.error_${error.message}`) || t("resolver.tree_build_failed")).css("color", "#e06c75");
        }
        await render(container);
    });
    $(container).find("#alr-last-result").on("click", openLastResultModal);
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
