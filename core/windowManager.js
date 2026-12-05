import { getLanguage, getSettings, isModuleEnabled, saveSettings, setLanguage, setModuleEnabled } from "./settingsStore.js";
import { t } from "./i18n.js";
import { makeDraggable, isolateScroll } from "../shared/utils.js";

const tabModules = {}; // id -> { titleKey, icon, mount(container), onShow(container)? }
let windowEl = null;
const initializedTabs = new Set();

const navigationGroups = [
    { id: "lore", titleKey: "nav.lore", icon: "fa-book-open", tabs: ["folders", "ai-lorebook-resolver", "chronicle", "extractor"] },
    { id: "chats", titleKey: "nav.chats", icon: "fa-comments", tabs: ["chat-organizer", "auto-style", "exporter", "advanced-notes"] },
    { id: "control", titleKey: "nav.control", icon: "fa-bullseye", tabs: ["omni-block", "tokens"] },
    { id: "system", titleKey: "nav.system", icon: "fa-screwdriver-wrench", tabs: ["cleaning", "gallery", "hidden-hub"] },
];

const settingsTab = { titleKey: "tab.settings", icon: "fa-gear", mount: mountModuleSettings };

export function registerTab(id, opts) {
    tabModules[id] = opts;
}

function syncModuleNavigation() {
    for (const id of Object.keys(tabModules)) {
        windowEl.find(`[data-tab="${id}"]`).prop("hidden", !isModuleEnabled(id));
    }
    windowEl.find(".stt-sidebar-accordion").each(function () {
        this.hidden = !this.querySelector(".stt-sidebar-nav-item:not([hidden])");
    });
}

function mountModuleSettings(container) {
    const ids = navigationGroups.flatMap(({ tabs }) => tabs).filter((id) => tabModules[id]);
    ids.push(...Object.keys(tabModules).filter((id) => !ids.includes(id)));
    $(container).html(`<section class="stt-module-settings">
        <h2>${t("tab.settings")}</h2>
        <p>${t("modules.intro")}</p>
        ${ids.map((id) => `<label class="stt-module-setting">
            <input type="checkbox" value="${id}" ${isModuleEnabled(id) ? "checked" : ""}>
            <span><strong>${t(tabModules[id].titleKey)}</strong><small>${t(tabModules[id].descriptionKey)}</small></span>
        </label>`).join("")}
    </section>`).on("change", "input[type=checkbox]", function () {
        const id = this.value;
        const module = tabModules[id];
        setModuleEnabled(id, this.checked);
        if (this.checked) {
            module.initBackground?.();
        } else {
            module.stopBackground?.();
            const panel = windowEl.find(`[data-panel="${id}"]`);
            if (initializedTabs.delete(id)) {
                module.unmount?.(panel[0]);
                // Replace the panel so delegated handlers and async work on the old node stay detached.
                panel.replaceWith(`<div class="stt-panel" data-panel="${id}" style="display:none"></div>`);
            }
            $(`.stt-simple-modal[data-module="${id}"]`).remove();
        }
        syncModuleNavigation();
    });
}

function buildWindow(preferredTab) {
    const ids = Object.keys(tabModules);
    const sidebarCollapsed = Boolean(getSettings().ui.sidebarCollapsed);

    const navItemHtml = (id) => {
        const m = id === "settings" ? settingsTab : tabModules[id];
        return `
            <button type="button" class="stt-sidebar-nav-item" data-tab="${id}" title="${t(m.titleKey)}" aria-label="${t(m.titleKey)}">
                <i class="fa-solid ${m.icon}" aria-hidden="true"></i>
                <span class="stt-sidebar-nav-label">${t(m.titleKey)}</span>
            </button>`;
    };

    const groupedIds = new Set(navigationGroups.flatMap((group) => group.tabs));
    const navigationHtml = navigationGroups.map((group, index) => {
        const groupTabs = [...group.tabs, ...(group.id === "system" ? ids.filter((id) => !groupedIds.has(id)) : [])]
            .filter((id) => tabModules[id]);
        if (!groupTabs.length) return "";
        return `<section class="stt-sidebar-accordion${index === 0 ? " is-open" : ""}" data-group="${group.id}">
            <button class="stt-sidebar-group-toggle" type="button" aria-expanded="${index === 0}" aria-controls="stt-sidebar-group-${group.id}">
                <i class="fa-solid ${group.icon}" aria-hidden="true"></i>
                <span class="stt-sidebar-group-label">${t(group.titleKey)}</span>
                <span class="stt-sidebar-group-arrow" aria-hidden="true">${index === 0 ? "▾" : "▸"}</span>
            </button>
            <div id="stt-sidebar-group-${group.id}" class="stt-sidebar-group-items">${groupTabs.map(navItemHtml).join("")}</div>
        </section>`;
    }).join("");

    const panelsHtml = [...ids, "settings"].map((id) => `
        <div class="stt-panel" data-panel="${id}" style="display:none"></div>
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
                        ${navigationHtml}
                    </nav>
                    <div class="stt-sidebar-footer">
                        <button id="stt-sidebar-toggle" class="stt-sidebar-toggle" type="button" title="${t(sidebarCollapsed ? "sidebar.expand" : "sidebar.collapse")}" aria-label="${t(sidebarCollapsed ? "sidebar.expand" : "sidebar.collapse")}" aria-expanded="${!sidebarCollapsed}">
                            <i class="fa-solid fa-angles-left" aria-hidden="true"></i>
                            <span class="stt-sidebar-toggle-label">${t(sidebarCollapsed ? "sidebar.expand" : "sidebar.collapse")}</span>
                        </button>
                        ${navItemHtml("settings")}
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
    syncModuleNavigation();

    el.find(".stt-sidebar-nav-item").on("click", function () {
        activateTab($(this).data("tab"));
    });

    el.find(".stt-sidebar-group-toggle").on("click", function () {
        const group = $(this).closest(".stt-sidebar-accordion");
        if (el.hasClass("stt-app--sidebar-collapsed")) {
            const ui = getSettings().ui;
            ui.sidebarCollapsed = false;
            saveSettings();
            setSidebarCollapsed(false);
        }
        setAccordionGroup(group.data("group"), !group.hasClass("is-open"));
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

    makeDraggable(el[0], el.find("#stt-header")[0], { minWidth: 769 });
    isolateScroll(el.find(".stt-body")[0]);
    activateTab(preferredTab ?? ids.find(isModuleEnabled) ?? "settings");
}

function activateTab(id) {
    const module = id === "settings" ? settingsTab : tabModules[id];
    if (!windowEl || !module || (id !== "settings" && !isModuleEnabled(id))) return;

    windowEl.find(".stt-sidebar-nav-item").removeClass("active").attr("aria-current", "false");
    windowEl.find(`.stt-sidebar-nav-item[data-tab="${id}"]`).addClass("active").attr("aria-current", "page");
    setAccordionGroup(windowEl.find(`.stt-sidebar-nav-item[data-tab="${id}"]`).closest(".stt-sidebar-accordion").data("group"), true);
    windowEl.find(".stt-panel").hide();
    const panel = windowEl.find(`.stt-panel[data-panel="${id}"]`);
    panel.show();

    if (!initializedTabs.has(id)) {
        module.mount(panel[0]);
        initializedTabs.add(id);
    } else if (typeof module.onShow === "function") {
        module.onShow(panel[0]);
    }
}

function setAccordionGroup(groupId, open) {
    if (!windowEl || !groupId) return;
    const groups = windowEl.find(".stt-sidebar-accordion");
    groups.removeClass("is-open").find(".stt-sidebar-group-toggle")
        .attr("aria-expanded", "false").find(".stt-sidebar-group-arrow").text("▸");
    if (!open) return;
    const group = groups.filter(`[data-group="${groupId}"]`).addClass("is-open");
    group.find(".stt-sidebar-group-toggle").attr("aria-expanded", "true").find(".stt-sidebar-group-arrow").text("▾");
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
    if (windowEl) {
        for (const id of initializedTabs) tabModules[id]?.unmount?.(windowEl.find(`[data-panel="${id}"]`)[0]);
        windowEl.remove();
    }
    windowEl = null;
    initializedTabs.clear();
    if (wasOpen) {
        buildWindow(activeTab);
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
    if (!isModuleEnabled(id)) return;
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
