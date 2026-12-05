import { getSettings } from "../../core/settingsStore.js";
import { t } from "../../core/i18n.js";
import * as state from "./state.js";
import { renderFolderPanel, bindPanelControls } from "./events.js";

let mounted = false;
let initialized = false;

/**
 * Запускается один раз при загрузке расширения, независимо от того,
 * открыто ли окно. Именно здесь живёт автоактивация лорбуков при смене
 * чата — фича должна работать в фоне (поведение сохранено как в оригинале).
 */
export function initBackground() {
    if (!initialized) {
        initialized = true;
        state.setRerenderCallback(() => { if (mounted) renderFolderPanel(); });
        state.registerChatChangeListener();
    }
    setTimeout(() => state.applyBindingsForChat(state.getCurrentChatId()), 1500);
}

export function unmount() { mounted = false; }

export function mount(container) {
    mounted = true;
    const settings = getSettings().lorebookFolders;

    $(container).html(`
        <div class="lf-panel">
            <div class="lf-top-actions">
                <input type="text" id="lf-search-input" placeholder="${t("folders.search_placeholder")}">
                <div class="lf-top-action-row">
                    <button id="lf-import-btn" class="menu_button" type="button"><i class="fa-solid fa-upload" aria-hidden="true"></i> ${t("folders.import_btn")}</button>
                    <button id="lf-export-btn" class="menu_button" type="button"><i class="fa-solid fa-download" aria-hidden="true"></i> ${t("folders.export_btn")}</button>
                    <button id="lf-create-folder" class="menu_button" type="button"><i class="fa-solid fa-folder-plus" aria-hidden="true"></i> ${t("folders.new_root")}</button>
                </div>
                <input type="file" id="lf-import-file" accept=".json" hidden>
            </div>
            <div id="lf-folder-list" class="${settings.isCompact ? "lf-compact" : ""}"></div>
        </div>
    `);

    bindPanelControls();
    renderFolderPanel();
}

export function onShow() {
    renderFolderPanel();
}
