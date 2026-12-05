import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { escapeHtml } from "../../shared/utils.js";

const TOPBAR_SELECTOR = "#top-settings-holder > *";
const DEFAULT_ICONS = ["🎲", "🎯", "⭐", "✨", "🔥", "💎", "🌙", "☀️", "🌸", "🍀", "🦋", "🐈", "🐉", "🦊", "🦄", "👑", "🔮", "🪄", "🗝️", "🔒", "📌", "📎", "📝", "📚", "🗂️", "💡", "⚙️", "🛠️", "🎨", "🎵", "🎮", "🕹️", "🚀", "🛸", "❤️", "💜", "💙", "🖤", "☕", "🌿"];
const mountedContainers = new Set();
let initialized = false;
let sniperMode = false;
let topbarObserver;
let topbarTimer;
let restoreListeners;

function config() { return getSettings().hiddenHub; }
function cube() { return $("#tbc-cube"); }
function panel() { return $("#tbc-panel"); }

function clamp(x, y, width, height) {
    return { x: Math.max(0, Math.min(Number(x) || 0, Math.max(0, innerWidth - width))), y: Math.max(0, Math.min(Number(y) || 0, Math.max(0, innerHeight - height))) };
}

function legacyButtonId(element, index) {
    if (element.id) return element.id;
    const className = [...element.classList].find((name) => !["drawer", "interactable", "closedIcon", "openIcon", "menu_button"].includes(name) && !name.startsWith("fa-") && !name.startsWith("tbc-"));
    if (className) return className;
    const title = element.getAttribute("title") || element.querySelector("[title]")?.getAttribute("title");
    return title ? `tbc-id-${btoa(encodeURIComponent(title)).replace(/[^a-zA-Z0-9]/g, "").slice(0, 15)}` : `tbc-btn-${index}`;
}

function getButtonId(element, index) {
    if (element.id) return `id:${element.id}`;
    const className = [...element.classList].find((name) => !["drawer", "interactable", "closedIcon", "openIcon", "menu_button"].includes(name) && !name.startsWith("fa-") && !name.startsWith("tbc-"));
    if (className) return `class:${className}`;
    const title = element.getAttribute("title") || element.querySelector("[title]")?.getAttribute("title");
    if (title) return `title:${stableHash(title)}`;
    return `position:${index}`;
}

function stableHash(value) {
    let hash = 2166136261;
    for (const character of String(value)) {
        hash ^= character.codePointAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
}

function topbarButtons() { return [...document.querySelectorAll(TOPBAR_SELECTOR)].filter((element) => !element.classList.contains("tbc-clone")); }

function details(element, index) {
    const icon = element.querySelector(".interactable, .drawer-icon, i");
    return {
        id: getButtonId(element, index),
        title: element.getAttribute("title") || element.querySelector("[title]")?.getAttribute("title") || getButtonId(element, index),
        icon: icon ? [...icon.classList].filter((name) => name.startsWith("fa")).join(" ") : "fa-solid fa-question",
    };
}

function hexToRgb(hex) {
    const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || "");
    return match ? `${parseInt(match[1], 16)}, ${parseInt(match[2], 16)}, ${parseInt(match[3], 16)}` : "180, 120, 255";
}

function updateAppearance() {
    const settings = config();
    document.documentElement.style.setProperty("--tbc-size", `${settings.cubeSize}px`);
    document.documentElement.style.setProperty("--tbc-color-rgb", hexToRgb(settings.cubeColor));
    document.documentElement.style.setProperty("--tbc-background", settings.cubeBackground);
    cube().text(settings.cubeIcon || "🎲");
}

function positionWidget() {
    if (!cube().length) return;
    const position = clamp(config().cubeX, config().cubeY, cube().outerWidth(), cube().outerHeight());
    cube().css({ left: position.x, top: position.y });
    panel().css({ left: position.x, top: position.y + cube().outerHeight() + 6 });
}

function closePanel() { cube().removeClass("tbc-open"); panel().removeClass("tbc-panel-open"); }

function restoreAfterClick(element) {
    if (!element.classList.contains("tbc-hidden-btn")) return;
    element.classList.remove("tbc-hidden-btn");
    const signal = restoreListeners.signal;
    setTimeout(() => {
        if (signal.aborted) return;
        const hideOnOutsideClick = (event) => {
            if (element.contains(event.target)) return;
            element.classList.add("tbc-hidden-btn");
            document.removeEventListener("click", hideOnOutsideClick);
        };
        document.addEventListener("click", hideOnOutsideClick, { signal });
    }, 50);
}

function clickElement(element) {
    restoreAfterClick(element);
    (element.classList.contains("interactable") ? element : element.querySelector(".interactable") || element).click();
}

function renderCubePanel() {
    const $panel = panel().empty();
    const settings = config();
    const buttons = topbarButtons().map(details).filter(({ id }) => settings.hiddenButtons.includes(id));
    const floating = settings.hiddenFloating.filter(({ selector }) => document.querySelector(selector));
    if (!buttons.length && !floating.length) return $panel.append('<div class="tbc-empty">Панель пуста</div>');
    buttons.forEach((button) => {
        const element = topbarButtons().find((candidate, index) => getButtonId(candidate, index) === button.id);
        if (!element) return;
        const $item = $(`<button class="tbc-panel-btn" type="button" title="${escapeHtml(button.title)}"><i class="${escapeHtml(button.icon)}"></i></button>`);
        $item.on("click", (event) => { event.stopPropagation(); closePanel(); clickElement(element); });
        $panel.append($item);
    });
    if (buttons.length && floating.length) $panel.append('<hr class="tbc-divider">');
    floating.forEach((item) => {
        const element = document.querySelector(item.selector);
        const icon = element.querySelector('[class*="fa-"]');
        const classes = icon ? [...icon.classList].filter((name) => name.startsWith("fa")).join(" ") : "";
        const label = String(item.title || "??").replace(/[^a-zA-Zа-яА-Я0-9]/g, "").slice(0, 2).toUpperCase() || "??";
        const $item = $(`<button class="tbc-panel-btn" type="button" title="${escapeHtml(item.title || item.selector)}">${classes ? `<i class="${escapeHtml(classes)}"></i>` : `<span class="tbc-text-icon">${escapeHtml(label)}</span>`}</button>`);
        $item.on("click", (event) => { event.stopPropagation(); closePanel(); clickElement(element); });
        $panel.append($item);
    });
}

function applyHiddenState() {
    topbarButtons().forEach((element, index) => element.classList.toggle("tbc-hidden-btn", config().hiddenButtons.includes(getButtonId(element, index))));
    config().hiddenFloating.forEach(({ selector }) => $(selector).addClass("tbc-hidden-btn"));
    renderCubePanel();
}

function refreshMounted() { for (const container of mountedContainers) render(container); }

function migrateTopbarIds() {
    const settings = config();
    if (settings.topbarIdsMigrated) return;
    const replacements = new Map(topbarButtons().map((element, index) => [legacyButtonId(element, index), getButtonId(element, index)]));
    settings.hiddenButtons = settings.hiddenButtons.map((id) => replacements.get(id) || id);
    settings.topbarIdsMigrated = true;
    saveSettings();
}

function toggleTopbarButton(id) {
    const hidden = config().hiddenButtons;
    const index = hidden.indexOf(id);
    if (index === -1) hidden.push(id); else hidden.splice(index, 1);
    saveSettings();
    applyHiddenState();
    refreshMounted();
}

function resetAll() {
    config().hiddenFloating.forEach(({ selector }) => $(selector).removeClass("tbc-hidden-btn"));
    config().hiddenButtons = [];
    config().hiddenFloating = [];
    saveSettings();
    closePanel();
    applyHiddenState();
    refreshMounted();
    toastr.warning("Все элементы возвращены на экран", "Скрытие кнопок");
}

function removeFloatingElement(selector) {
    const element = document.querySelector(selector);
    if (element) element.classList.remove("tbc-hidden-btn");
    config().hiddenFloating = config().hiddenFloating.filter((item) => item.selector !== selector);
    saveSettings();
    renderCubePanel();
    refreshMounted();
}

function stopSniperMode() {
    sniperMode = false;
    $("body, *").css("cursor", "").css("outline", "");
    $(document).off(".tbc-sniper");
    refreshMounted();
}

function captureFloatingElement(target) {
    const element = $(target).closest("[id]")[0] || target;
    if (!element.id) {
        toastr.warning("Не удалось поймать элемент: у него нет ID.", "Скрытие кнопок");
        return stopSniperMode();
    }
    const selector = `#${CSS.escape(element.id)}`;
    if (isCriticalElement(element) && !confirm(`Элемент «${element.title || element.id}» может быть частью основного интерфейса SillyTavern. Спрятать его в кубик?`)) {
        return stopSniperMode();
    }
    if (!config().hiddenFloating.some((item) => item.selector === selector)) {
        config().hiddenFloating.push({ selector, title: element.title || element.id });
        saveSettings();
    }
    $(element).addClass("tbc-hidden-btn");
    renderCubePanel();
    toastr.success("Элемент спрятан в кубик!", "Скрытие кнопок");
    stopSniperMode();
}

function isCriticalElement(element) {
    return Boolean(element.closest("#top-settings-holder, #form_sheld, #send_form, #chat, #sheld, #rm_button_selected_ch, #right-nav-panel, #left-nav-panel"));
}

function toggleSniperMode() {
    if (sniperMode) return stopSniperMode();
    sniperMode = true;
    toastr.info("Наведите на плавающий элемент и кликните по нему. Esc отменяет выбор.", "Режим охоты");
    $("body").css("cursor", "crosshair");
    $(document).on("mouseover.tbc-sniper", (event) => {
        if (!$(event.target).closest("#tbc-cube, #tbc-panel, #stt-window").length) $(event.target).css("outline", "2px solid #880000");
    }).on("mouseout.tbc-sniper", (event) => $(event.target).css("outline", ""))
        .on("click.tbc-sniper", (event) => {
            if ($(event.target).closest("#tbc-cube, #tbc-panel, #stt-window").length) return;
            event.preventDefault(); event.stopPropagation(); captureFloatingElement(event.target);
        }).on("keydown.tbc-sniper", (event) => { if (event.key === "Escape") stopSniperMode(); });
    refreshMounted();
}

function createCube() {
    if (cube().length) return;
    $("body").append('<button id="tbc-cube" type="button" title="Клик: открыть. Правый клик: вернуть всё. Перетаскивание: переместить."></button><div id="tbc-panel"></div>');
    let drag;
    cube().on("pointerdown", (event) => {
        if (event.button !== 0) return;
        const position = cube().position();
        drag = { x: event.clientX, y: event.clientY, offsetX: event.clientX - position.left, offsetY: event.clientY - position.top, moved: false };
        cube()[0].setPointerCapture?.(event.pointerId);
    }).on("pointermove", (event) => {
        if (!drag) return;
        drag.moved ||= Math.abs(event.clientX - drag.x) > 5 || Math.abs(event.clientY - drag.y) > 5;
        if (!drag.moved) return;
        const position = clamp(event.clientX - drag.offsetX, event.clientY - drag.offsetY, cube().outerWidth(), cube().outerHeight());
        cube().css({ left: position.x, top: position.y }); panel().css({ left: position.x, top: position.y + cube().outerHeight() + 6 });
    }).on("pointerup pointercancel", () => {
        if (!drag) return;
        if (drag.moved) { config().cubeX = parseInt(cube().css("left"), 10) || 0; config().cubeY = parseInt(cube().css("top"), 10) || 0; saveSettings(); }
        else { cube().toggleClass("tbc-open"); panel().toggleClass("tbc-panel-open", cube().hasClass("tbc-open")); if (cube().hasClass("tbc-open")) renderCubePanel(); }
        drag = null;
    }).on("contextmenu", (event) => { event.preventDefault(); resetAll(); });
    $(document).on("click.hidden-hub", (event) => { if (!$(event.target).closest("#tbc-cube, #tbc-panel").length) closePanel(); });
    $(window).on("resize.hidden-hub", positionWidget);
    updateAppearance(); positionWidget();
}

function render(container) {
    const settings = config();
    const $container = $(container);
    $container.off(".hidden-hub");
    const rows = topbarButtons().map((element, index) => {
        const button = details(element, index);
        return `<label class="hh-button-row"><input class="hh-topbar-toggle" type="checkbox" value="${escapeHtml(button.id)}" ${settings.hiddenButtons.includes(button.id) ? "checked" : ""}><i class="${escapeHtml(button.icon)}" aria-hidden="true"></i><span>${escapeHtml(button.title)}</span></label>`;
    }).join("") || '<p class="hh-empty">Кнопки верхней панели пока не найдены.</p>';
    const floating = settings.hiddenFloating.map((item) => {
        const found = Boolean(document.querySelector(item.selector));
        return `<div class="hh-floating-row ${found ? "" : "hh-floating-row--missing"}"><span title="${escapeHtml(item.selector)}">${escapeHtml(item.title || item.selector)}</span><small>${found ? item.selector : "Элемент сейчас не найден"}</small><button class="hh-floating-remove" type="button" data-selector="${escapeHtml(item.selector)}" title="Вернуть и удалить из кубика"><i class="fa-solid fa-xmark" aria-hidden="true"></i><span class="visually-hidden">Удалить</span></button></div>`;
    }).join("") || '<p class="hh-empty">Захваченных плавающих элементов пока нет.</p>';
    const iconChoices = DEFAULT_ICONS.map((icon) => `<button class="hh-icon-choice ${settings.cubeIcon === icon ? "is-selected" : ""}" type="button" data-icon="${escapeHtml(icon)}" title="Выбрать ${escapeHtml(icon)}">${escapeHtml(icon)}</button>`).join("");
    $container.html(`<div class="hh-panel"><header><h2>Hidden Hub</h2><p>Скрывает кнопки верхней панели и плавающие элементы в перемещаемый кубик поверх чата.</p></header><section class="hh-section"><div class="hh-section-heading"><h3>Кнопки верхней панели</h3><button id="hh-refresh" class="menu_button" type="button">Обновить список</button></div><div class="hh-button-list">${rows}</div></section><section class="hh-section"><h3>Внешний вид кубика</h3><div class="hh-appearance"><label>Размер <input id="hh-size" type="range" min="30" max="80" step="2" value="${settings.cubeSize}"><output>${settings.cubeSize}px</output></label><label>Свой значок <input id="hh-icon" type="text" maxlength="12" value="${escapeHtml(settings.cubeIcon)}"></label><label>Цвет рамки и свечения <input id="hh-color" type="color" value="${escapeHtml(settings.cubeColor)}"></label><label>Фон кубика <input id="hh-background" type="color" value="${escapeHtml(settings.cubeBackground)}"></label></div><div class="hh-icon-picker" role="group" aria-label="Предустановленные значки">${iconChoices}</div></section><section class="hh-section"><h3>Плавающие элементы</h3><p>Режим захвата позволяет выбрать элемент с ID вне окна Inkwell и спрятать его в кубик. Для элементов основного интерфейса потребуется подтверждение.</p><div class="hh-floating-list">${floating}</div><div class="hh-actions"><button id="hh-sniper" class="menu_button" type="button">${sniperMode ? "Отменить захват" : "Поймать элемент"}</button><button id="hh-reset" class="menu_button" type="button">Вернуть всё</button></div></section></div>`);
    $container.find(".hh-panel > header h2").text("Скрытие кнопок");
    $container.on("change.hidden-hub", ".hh-topbar-toggle", function () { toggleTopbarButton(String(this.value)); });
    $container.on("click.hidden-hub", "#hh-refresh", () => render(container));
    $container.on("input.hidden-hub", "#hh-size", function () { settings.cubeSize = Number(this.value); $container.find("output").text(`${settings.cubeSize}px`); updateAppearance(); positionWidget(); saveSettings(); });
    $container.on("input.hidden-hub", "#hh-icon", function () { settings.cubeIcon = this.value; updateAppearance(); saveSettings(); });
    $container.on("input.hidden-hub", "#hh-color", function () { settings.cubeColor = this.value; updateAppearance(); saveSettings(); });
    $container.on("input.hidden-hub", "#hh-background", function () { settings.cubeBackground = this.value; updateAppearance(); saveSettings(); });
    $container.on("click.hidden-hub", ".hh-icon-choice", function () { settings.cubeIcon = String($(this).data("icon")); updateAppearance(); saveSettings(); render(container); });
    $container.on("click.hidden-hub", "#hh-sniper", toggleSniperMode);
    $container.on("click.hidden-hub", "#hh-reset", resetAll);
    $container.on("click.hidden-hub", ".hh-floating-remove", function () { removeFloatingElement(String($(this).data("selector"))); });
}

export function initBackground() {
    if (initialized) return;
    initialized = true;
    restoreListeners = new AbortController();
    const waitForTopbar = (attempts = 20) => {
        if (topbarButtons().length) {
            migrateTopbarIds();
            createCube(); applyHiddenState();
            topbarObserver = new MutationObserver((mutations) => {
                if (!mutations.some((mutation) => mutation.addedNodes.length || mutation.removedNodes.length)) return;
                clearTimeout(topbarTimer);
                topbarTimer = setTimeout(() => { applyHiddenState(); refreshMounted(); }, 500);
            });
            topbarObserver.observe(document.getElementById("top-settings-holder"), { childList: true });
        } else if (attempts) topbarTimer = setTimeout(() => waitForTopbar(attempts - 1), 300);
        else console.warn("[ST-Inkwell Hidden Hub] Верхняя панель не найдена.");
    };
    waitForTopbar();
}

export function stopBackground() {
    initialized = false;
    restoreListeners?.abort();
    clearTimeout(topbarTimer);
    topbarObserver?.disconnect();
    topbarObserver = null;
    if (sniperMode) stopSniperMode();
    $(document).off(".hidden-hub");
    $(window).off(".hidden-hub");
    cube().remove();
    panel().remove();
    $(".tbc-hidden-btn").removeClass("tbc-hidden-btn");
}

export function unmount(container) { mountedContainers.delete(container); }

export function mount(container) { mountedContainers.add(container); render(container); }
export function onShow(container) { render(container); }
