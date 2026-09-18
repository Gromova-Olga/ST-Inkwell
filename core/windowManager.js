import { getLanguage, getSettings, saveSettings, setLanguage } from "./settingsStore.js";
import { t } from "./i18n.js";
import { makeDraggable, isolateScroll } from "../shared/utils.js";

const tabModules = {}; // id -> { titleKey, icon, mount(container), onShow(container)? }
let windowEl = null;
const initializedTabs = new Set();

const primaryTabIds = ["folders", "ai-lorebook-resolver", "chronicle"];
const secondaryTabIds = ["extractor", "exporter"];

export function registerTab(id, opts) {
    tabModules[id] = opts;
}

function buildWindow() {
    const ids = Object.keys(tabModules);
    const sidebarCollapsed = Boolean(getSettings().ui.sidebarCollapsed);

    const navItemHtml = (id) => {
        const m = tabModules[id];
        return `
            <button class="stt-sidebar-nav-item" data-tab="${id}" title="${t(m.titleKey)}" aria-label="${t(m.titleKey)}">
                <i class="fa-solid ${m.icon}" aria-hidden="true"></i>
                <span class="stt-sidebar-nav-label">${t(m.titleKey)}</span>
            </button>`;
    };

    // Keep ungrouped future tabs reachable if a module is registered later.
    const groupedIds = new Set([...primaryTabIds, ...secondaryTabIds]);
    const primaryIds = [...primaryTabIds.filter((id) => tabModules[id]), ...ids.filter((id) => !groupedIds.has(id))];
    const secondaryIds = secondaryTabIds.filter((id) => tabModules[id]);
    const primaryNavHtml = primaryIds.map(navItemHtml).join("");
    const secondaryNavHtml = secondaryIds.map(navItemHtml).join("");

    const panelsHtml = ids.map((id, i) => `
        <div class="stt-panel" data-panel="${id}" style="${i === 0 ? "" : "display:none"}"></div>
    `).join("");

    const el = $(`
        <div id="stt-window" class="stt-window stt-app st-inkwell-app${sidebarCollapsed ? " stt-app--sidebar-collapsed" : ""}" data-theme="${getTheme()}">
            <div id="stt-header" class="stt-header">
                <div class="stt-title"><i class="fa-solid fa-toolbox"></i> <span>${t("window.title")}</span></div>
                <div class="stt-header-actions">
                    <button id="stt-theme-toggle" class="stt-theme-toggle" type="button" title="${getThemeToggleLabel()}" aria-label="${getThemeToggleLabel()}" aria-pressed="${getTheme() === "dark"}">
                        <i class="fa-solid ${getTheme() === "dark" ? "fa-sun" : "fa-moon"}" aria-hidden="true"></i>
                    </button>
                    <i id="stt-lang-toggle" class="fa-solid fa-language" title="RU / EN"></i>
                    <i id="stt-close" class="fa-solid fa-xmark" title="${t("common.close")}"></i>
                </div>
            </div>
            <div class="stt-app-shell">
                <aside class="stt-sidebar" aria-label="${t("window.title")}">
                    <nav class="stt-sidebar-nav">
                        <div class="stt-sidebar-group">${primaryNavHtml}</div>
                        <div class="stt-sidebar-spacer" aria-hidden="true"></div>
                        <div class="stt-sidebar-group stt-sidebar-group--utility">${secondaryNavHtml}</div>
                    </nav>
                    <div class="stt-sidebar-footer">
                        <button id="stt-sidebar-toggle" class="stt-sidebar-toggle" type="button" title="${t(sidebarCollapsed ? "sidebar.expand" : "sidebar.collapse")}" aria-label="${t(sidebarCollapsed ? "sidebar.expand" : "sidebar.collapse")}" aria-expanded="${!sidebarCollapsed}">
                            <i class="fa-solid fa-angles-left" aria-hidden="true"></i>
                            <span class="stt-sidebar-toggle-label">${t(sidebarCollapsed ? "sidebar.expand" : "sidebar.collapse")}</span>
                        </button>
                    </div>
                </aside>
                <main class="stt-main">
                    <div class="stt-body">${panelsHtml}</div>
                </main>
            </div>
        </div>
    `);

    $("body").append(el);
    windowEl = el;

    el.find(".stt-sidebar-nav-item").on("click", function () {
        activateTab($(this).data("tab"));
    });

    el.find("#stt-sidebar-toggle").on("click", () => {
        const ui = getSettings().ui;
        ui.sidebarCollapsed = !ui.sidebarCollapsed;
        saveSettings();
        setSidebarCollapsed(ui.sidebarCollapsed);
    });

    el.find("#stt-close").on("click", closeWindow);
    el.find("#stt-theme-toggle").on("click", () => {
        const theme = getTheme() === "dark" ? "light" : "dark";
        getSettings().ui.theme = theme;
        saveSettings();
        applyTheme(el[0], theme);
    });
    el.find("#stt-lang-toggle").on("click", () => {
        setLanguage(getLanguage() === "ru" ? "en" : "ru");
        rebuildWindow();
    });

const headerEl = el.find("#stt-header")[0];
    const windowNode = el[0];

    // Фикс прыжка окна при первом перетаскивании
    headerEl.addEventListener("mousedown", () => {
        // Если марджин еще не сброшен
        if (windowNode.style.marginLeft !== '0px') {
            const rect = windowNode.getBoundingClientRect();
            windowNode.style.marginLeft = '0px';
            windowNode.style.transform = 'none';
            windowNode.style.left = rect.left + 'px';
            windowNode.style.top = rect.top + 'px';
        }
    }, { capture: true }); // Перехватываем клик ДО того, как сработает makeDraggable

    makeDraggable(windowNode, headerEl);
    isolateScroll(el.find(".stt-body")[0]);
    const firstId = ids[0];
    if (firstId) activateTab(firstId);
}

function activateTab(id) {
    if (!windowEl || !tabModules[id]) return;

    windowEl.find(".stt-sidebar-nav-item").removeClass("active").attr("aria-current", "false");
    windowEl.find(`.stt-sidebar-nav-item[data-tab="${id}"]`).addClass("active").attr("aria-current", "page");
    windowEl.find(".stt-panel").hide();
    const panel = windowEl.find(`.stt-panel[data-panel="${id}"]`);
    panel.show();

    if (!initializedTabs.has(id)) {
        tabModules[id].mount(panel[0]);
        initializedTabs.add(id);
    } else if (typeof tabModules[id].onShow === "function") {
        tabModules[id].onShow(panel[0]);
    }
}

function setSidebarCollapsed(collapsed) {
    if (!windowEl) return;
    windowEl.toggleClass("stt-app--sidebar-collapsed", collapsed);
    const toggle = windowEl.find("#stt-sidebar-toggle");
    const label = t(collapsed ? "sidebar.expand" : "sidebar.collapse");
    toggle.attr({ title: label, "aria-label": label, "aria-expanded": String(!collapsed) });
    toggle.find("i").toggleClass("fa-angles-left", !collapsed).toggleClass("fa-angles-right", collapsed);
    toggle.find(".stt-sidebar-toggle-label").text(label);
}

function getTheme() {
    return getSettings().ui.theme === "dark" ? "dark" : "light";
}

function getThemeToggleLabel() {
    return getTheme() === "dark" ? "Switch to light theme" : "Switch to dark theme";
}

function applyTheme(element, theme) {
    const isDark = theme === "dark";
    element.dataset.theme = theme;
    element.classList.toggle("stt-app--dark", isDark);
    const toggle = element.querySelector("#stt-theme-toggle");
    if (!toggle) return;

    const label = getThemeToggleLabel();
    toggle.setAttribute("title", label);
    toggle.setAttribute("aria-label", label);
    toggle.setAttribute("aria-pressed", String(isDark));
    toggle.querySelector("i")?.classList.toggle("fa-sun", isDark);
    toggle.querySelector("i")?.classList.toggle("fa-moon", !isDark);
}

function rebuildWindow() {
    const wasOpen = !!windowEl;
    const activeTab = windowEl ? windowEl.find(".stt-sidebar-nav-item.active").data("tab") : null;
    if (windowEl) windowEl.remove();
    windowEl = null;
    initializedTabs.clear();
    if (wasOpen) {
        buildWindow();
        if (activeTab) activateTab(activeTab);
    }
}

export function openWindow() {
    if (windowEl) {
        windowEl.show();
        return;
    }
    buildWindow();
}

export function openWindowToTab(id) {
    openWindow();
    activateTab(id);
}

export function closeWindow() {
    if (windowEl) windowEl.hide();
}

export function toggleWindow() {
    if (windowEl && windowEl.is(":visible")) {
        closeWindow();
    } else {
        openWindow();
    }
}
