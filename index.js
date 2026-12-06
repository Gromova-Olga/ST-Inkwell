import { registerTab, toggleWindow, openWindowToTab } from "./core/windowManager.js";
import { t } from "./core/i18n.js";
import { isModuleEnabled, removeLegacySyncSettings, saveSettings } from "./core/settingsStore.js";
import * as folders from "./modules/lorebook-folders/index.js";
import * as exporter from "./modules/chat-exporter/index.js";
import * as extractor from "./modules/lorebook-extractor/index.js";
import * as chronicle from "./modules/chronicle/index.js";
import * as aiLorebookResolver from "./modules/ai-lorebook-resolver/suppression.js";
import * as aiLorebookResolverUi from "./modules/ai-lorebook-resolver/index.js";
import * as imageGallery from "./modules/image-gallery/index.js";
import * as cleaning from "./modules/cleaning/index.js";
import * as tokenTracker from "./modules/token-tracker/index.js";
import * as advancedNotes from "./modules/advanced-notes/index.js";
import * as autoStyle from "./modules/auto-style/index.js";
import * as hiddenHub from "./modules/hidden-hub/index.js";
import * as omniBlock from "./modules/omni-block/index.js";
import * as chatOrganizer from "./modules/chat-organizer/index.js";

const EXTENSION_NAME = "ST-Inkwell";

// Install before DOM-ready so requests made while the UI is initializing are counted too.
if (isModuleEnabled("tokens")) tokenTracker.initBackground();

function createTopBarIcon() {
    if ($("#stt-drawer-icon").length) return;

    // Та же разметка, что использует сама SillyTavern и остальные расширения
    // для иконок в шапке (drawer / drawer-toggle / drawer-icon) — за счёт этого
    // иконка автоматически получает правильный размер и цвет темы, без хардкода.
    const btn = $(`
        <div id="stt-drawer" class="drawer">
            <div class="drawer-toggle drawer-header">
                <div id="stt-drawer-icon" class="drawer-icon fa-solid fa-toolbox interactable" title="${t("window.title")}" tabindex="0" role="button"></div>
            </div>
        </div>
    `);

    const holder = $("#top-settings-holder");
    if (holder.length) {
        holder.append(btn);
    } else {
        $("body").append(btn.css({ position: "fixed", top: "8px", right: "8px", zIndex: 9999 }));
    }

    // Реального выпадающего drawer-content у нас нет — просто открываем своё окно
    $("#stt-drawer-icon").on("click", toggleWindow);
}

function addPerMessageButton() {
    if (!isModuleEnabled("exporter")) return;
    $(".mes_buttons").each(function () {
        if ($(this).find(".stt-mes-btn").length === 0) {
            $(this).prepend(`<div class="stt-mes-btn mes_button fa-solid fa-toolbox interactable" title="${t("window.title")}" tabindex="0" role="button"></div>`);
        }
    });
}

let perMessageObserver;

function initPerMessageButton() {
    $(document).on("click.inkwell-exporter", ".stt-mes-btn", () => openWindowToTab("exporter"));

    addPerMessageButton();

    const chatEl = document.getElementById("chat");
    if (chatEl) {
        perMessageObserver = new MutationObserver(addPerMessageButton);
        perMessageObserver.observe(chatEl, { childList: true, subtree: true });
    }
}

function stopPerMessageButton() {
    perMessageObserver?.disconnect();
    $(document).off(".inkwell-exporter");
    $(".stt-mes-btn").remove();
}

function initChronicleReset() {
    $(document).on('click', '#st_toolkit_reset_presets_btn', async () => {
        if (!isModuleEnabled("chronicle")) return;
        const confirmReset = confirm("Обновить встроенные пресеты? Это сбросит текущие настройки модуля chronicle и перезагрузит страницу.");
        
        if (confirmReset) {
            const context = SillyTavern.getContext();
            
            if (context.extensionSettings && context.extensionSettings[EXTENSION_NAME]) {
                
                // 1. Зачищаем старые пресеты
                delete context.extensionSettings[EXTENSION_NAME].chronicle;
                
                // 2. Вызываем сохранение (оно запустит таймер дебаунса ST)
                saveSettings();
                
                // 3. Меняем вид кнопки, чтобы было понятно, что мы ждем записи
                const $btn = $('#st_toolkit_reset_presets_btn');
                $btn.html('<i class="fa-solid fa-hourglass-half fa-spin"></i> Сохраняем на диск...');
                $btn.css('pointer-events', 'none'); // Блокируем повторные клики
                
                // 4. Ждем целых 3 секунды! Этого с запасом хватит, чтобы ST
                // отправил запрос к API и физически перезаписал файл settings.json
                setTimeout(() => {
                    location.reload();
                }, 3000); 
            }
        }
    });
}

jQuery(async () => {
    console.log(`[${EXTENSION_NAME}] Loading...`);
    try {
        removeLegacySyncSettings();
        createTopBarIcon();
        const modules = [
            ["folders", "fa-folder-tree", folders],
            ["extractor", "fa-book-open", extractor],
            ["exporter", "fa-file-export", { ...exporter, initBackground: initPerMessageButton, stopBackground: stopPerMessageButton }],
            ["chronicle", "fa-scroll", chronicle],
            ["ai-lorebook-resolver", "fa-wand-magic-sparkles", { ...aiLorebookResolverUi, ...aiLorebookResolver }],
            ["gallery", "fa-images", imageGallery],
            ["cleaning", "fa-broom", cleaning],
            ["tokens", "fa-coins", tokenTracker],
            ["advanced-notes", "fa-note-sticky", advancedNotes],
            ["auto-style", "fa-palette", autoStyle],
            ["hidden-hub", "fa-dice", hiddenHub],
            ["omni-block", "fa-dragon", omniBlock],
            ["chat-organizer", "fa-folder-open", chatOrganizer],
        ];
        for (const [id, icon, module] of modules) {
            const key = id.replaceAll("-", "_");
            registerTab(id, { ...module, titleKey: `tab.${key}`, descriptionKey: `modules.${key}`, icon });
        }
        for (const [id, , module] of modules) {
            if (!isModuleEnabled(id)) continue;
            try { await module.initBackground?.(); }
            catch (error) { console.error(`[${EXTENSION_NAME}] Module ${id} failed to initialize:`, error); }
        }

        initChronicleReset();

        console.log(`[${EXTENSION_NAME}] ✅ Loaded successfully`);
    } catch (error) {
        console.error(`[${EXTENSION_NAME}] ❌ Failed to load:`, error);
    }
});
