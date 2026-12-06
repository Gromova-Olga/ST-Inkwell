import { getContext } from "../../core/stApi.js";
import { getSettings, isModuleEnabled, saveSettings } from "../../core/settingsStore.js";
import { escapeHtml } from "../../shared/utils.js";
import { calculateCost, compactTokenData, extractUsage, isChatCompletionUrl, pricingForProfile, profileFromRequest } from "./core.mjs";

const FETCH_PATCH = Symbol.for("ST-Inkwell.tokenTracker.fetchPatch");
const XHR_PATCH = Symbol.for("ST-Inkwell.tokenTracker.xhrPatch");
const SOURCE_HEADER = "x-st-inkwell-source";
const PROFILE_HEADER = "x-st-inkwell-profile";
const PERIODS = [1, 3, 7, 14, 30];
const state = { period: 30, source: "all", profileKey: "all" };

function trackerSettings() {
    return getSettings().tokenTracker;
}

function activeChatId() {
    const context = getContext();
    return context?.getCurrentChatId?.() ?? context?.chatId ?? "";
}

function requestUrl(input) {
    return typeof input === "string" ? input : input?.url;
}

function requestHeaders(init) {
    return new Headers(init?.headers || (init instanceof Request ? init.headers : undefined));
}

function requestSource(headers) {
    const source = headers.get(SOURCE_HEADER);
    return source === "resolver" || source === "indexer" ? source : "message";
}

function requestBody(init) {
    if (typeof init?.body !== "string") return {};
    try { return JSON.parse(init.body); } catch { return {}; }
}

function requestContext(source, headers, body) {
    const context = getContext();
    let profileName = headers.get(PROFILE_HEADER);
    if (profileName && headers.get("x-st-inkwell-profile-encoding") === "uri") {
        try { profileName = decodeURIComponent(profileName); } catch { /* Keep malformed metadata readable. */ }
    }
    return {
        chatId: activeChatId(),
        messageIndex: Array.isArray(context?.chat) ? context.chat.length : 0,
        source,
        ...profileFromRequest(body, profileName),
        timestamp: Date.now(),
    };
}

function saveRecord(record) {
    const config = trackerSettings();
    const compacted = compactTokenData(config.records, config.dailyAggregates);
    config.records = [...compacted.records, record];
    config.dailyAggregates = compacted.dailyAggregates;
    saveSettings();
}

async function maybeRecordUsage(url, response, context) {
    if (!isChatCompletionUrl(url) || !response.ok) return;
    try {
        const usage = extractUsage(await response.json());
        if (usage && isModuleEnabled("tokens")) saveRecord({ ...context, ...usage });
    } catch {
        // A non-JSON or malformed backend response is not token usage data.
    }
}

export function initBackground() {
    // ConnectionProfileApi uses XHR; fetch interception alone misses resolver/indexer usage.
    if (!window[XHR_PATCH] && typeof XMLHttpRequest === "function") {
        window[XHR_PATCH] = true;
        const requests = new WeakMap();
        const prototype = XMLHttpRequest.prototype;
        const open = prototype.open;
        const setHeader = prototype.setRequestHeader;
        const send = prototype.send;
        prototype.open = function (method, url, ...rest) {
            const result = open.call(this, method, url, ...rest);
            requests.set(this, { url: String(url), headers: new Headers() });
            return result;
        };
        prototype.setRequestHeader = function (key, value) {
            const result = setHeader.call(this, key, value);
            requests.get(this)?.headers.append(key, value);
            return result;
        };
        prototype.send = function (body) {
            const request = requests.get(this);
            if (request && isModuleEnabled("tokens") && isChatCompletionUrl(request.url)) {
                const context = requestContext(requestSource(request.headers), request.headers, requestBody({ body }));
                const onLoad = () => {
                    if (!isModuleEnabled("tokens")) return;
                    void maybeRecordUsage(request.url, {
                        ok: this.status >= 200 && this.status < 300,
                        json: async () => this.responseType === "json" ? this.response : JSON.parse(this.responseText),
                    }, context);
                };
                this.addEventListener("load", onLoad, { once: true });
                this.addEventListener("loadend", () => this.removeEventListener("load", onLoad), { once: true });
            }
            return send.call(this, body);
        };
    }
    if (window[FETCH_PATCH]) return;
    const previousFetch = window.fetch;
    if (typeof previousFetch !== "function") return;
    window[FETCH_PATCH] = true;
    window.fetch = async function (...args) {
        if (!isModuleEnabled("tokens")) return previousFetch.apply(this, args);
        const url = requestUrl(args[0]);
        if (!isChatCompletionUrl(url)) return previousFetch.apply(this, args);
        const init = args[1] || args[0];
        const headers = requestHeaders(init);
        const context = requestContext(requestSource(headers), headers, requestBody(init));
        const response = await previousFetch.apply(this, args);
        if (isModuleEnabled("tokens")) void maybeRecordUsage(url, response.clone(), context);
        return response;
    };
}

function visibleRecords() {
    const cutoff = Date.now() - state.period * 24 * 60 * 60 * 1000;
    const chatId = activeChatId();
    return trackerSettings().records
        .filter((record) => Number(record.timestamp) >= cutoff && (!chatId || String(record.chatId) === String(chatId)) && (state.source === "all" || record.source === state.source) && (state.profileKey === "all" || record.profileKey === state.profileKey))
        .sort((a, b) => b.timestamp - a.timestamp);
}

function sourceLabel(source) {
    return { message: "Сообщение", resolver: "Resolver", indexer: "Indexer" }[source] || source;
}

function formatCost(cost) {
    return Number(cost).toLocaleString(undefined, { maximumFractionDigits: 6 });
}

function knownProfiles(config) {
    const profiles = new Map(Object.entries(config.pricingByProfile).map(([key, value]) => [key, value.label || key]));
    config.records.forEach((record) => profiles.set(record.profileKey || "legacy:unknown", record.profileLabel || record.profileKey || "Ранее записанная модель"));
    return [...profiles].sort((a, b) => a[1].localeCompare(b[1]));
}

function selectedPricing(config) {
    return pricingForProfile(config.pricingByProfile, state.profileKey);
}

function recordProfileKey(record) {
    return record.profileKey || "legacy:unknown";
}

function formatRecordTotal(record, config) {
    const pricing = pricingForProfile(config.pricingByProfile, recordProfileKey(record));
    const value = formatCost(calculateCost(record, pricing));
    return pricing.mode === "perPrice" ? `${value} ${pricing.currency}` : value;
}

function currentColumnLabel(config) {
    const pricing = selectedPricing(config);
    return state.profileKey !== "all" && pricing.mode === "perToken" ? "Итого" : `Стоимость${state.profileKey !== "all" ? ` (${pricing.currency})` : ""}`;
}

function render(container) {
    const config = trackerSettings();
    const chatId = activeChatId();
    const records = visibleRecords();
    const totals = records.reduce((sum, record) => ({ input: sum.input + (Number(record.inputTokens) || 0), output: sum.output + (Number(record.outputTokens) || 0) }), { input: 0, output: 0 });
    const totalsByPricing = records.reduce((result, record) => {
        const pricing = pricingForProfile(config.pricingByProfile, recordProfileKey(record));
        const key = `${pricing.mode}:${pricing.currency || ""}`;
        result.set(key, (result.get(key) || 0) + calculateCost(record, pricing));
        return result;
    }, new Map());
    const totalValue = [...totalsByPricing].map(([key, value]) => { const [mode, currency] = key.split(":"); return `${formatCost(value)}${mode === "perPrice" ? ` ${currency}` : ""}`; }).join(" · ") || "0";
    const rows = records.map((record) => `<tr title="Чат: ${escapeHtml(String(record.chatId || "неизвестен"))}"><td>${new Date(record.timestamp).toLocaleString()}</td><td>${sourceLabel(record.source)}</td><td title="${escapeHtml(record.profileLabel || record.profileKey || "")}">${escapeHtml(record.model || "неизвестна")}</td><td>${Number(record.inputTokens || 0).toLocaleString()}</td><td>${Number(record.outputTokens || 0).toLocaleString()}</td><td>${formatRecordTotal(record, config)}</td></tr>`).join("");
    $(container).find("#tt-period").val(String(state.period));
    $(container).find("#tt-scope").text(chatId ? `Текущий чат: ${chatId}` : "Все чаты");
    $(container).find("#tt-source").val(state.source);
    const profiles = knownProfiles(config);
    if (state.profileKey !== "all" && !profiles.some(([key]) => key === state.profileKey)) state.profileKey = "all";
    const pricing = selectedPricing(config);
    $(container).find("#tt-profile").html(`<option value="all">Все профили и модели</option>${profiles.map(([key, label]) => `<option value="${escapeHtml(key)}">${escapeHtml(label)}</option>`).join("")}`).val(state.profileKey);
    $(container).find("#tt-mode").val(pricing.mode);
    $(container).find("#tt-currency").val(pricing.currency);
    $(container).find("#tt-input-rate").val(pricing.inputRate);
    $(container).find("#tt-output-rate").val(pricing.outputRate);
    $(container).find(".tt-currency-field").toggle(pricing.mode === "perPrice");
    const profileSelected = state.profileKey !== "all";
    $(container).find("#tt-mode, #tt-currency, #tt-input-rate, #tt-output-rate").prop("disabled", !profileSelected);
    $(container).find("#tt-pricing-hint").toggle(!profileSelected);
    $(container).find(".tt-rate-label").text(pricing.mode === "perPrice" ? "Цена input за 1M" : "Input x");
    $(container).find(".tt-output-label").text(pricing.mode === "perPrice" ? "Цена output за 1M" : "Output x");
    $(container).find("#tt-cost-heading").text(currentColumnLabel(config));
    $(container).find("#tt-body").html(rows || `<tr><td colspan="6" class="tt-empty">За выбранный период запросов с usage нет.</td></tr>`);
    $(container).find("#tt-total").text(`Итого: input ${totals.input.toLocaleString()}, output ${totals.output.toLocaleString()}, ${currentColumnLabel(config).toLowerCase()} ${totalValue}`);
}

export function mount(container) {
    $(container).html(`<div class="tt-panel"><p>Usage собирается из ответов chat-completion запросов. Инжектированный лор внутри основного запроса учитывается как часть сообщения.</p><div class="tt-toolbar"><strong id="tt-scope"></strong><label>Период <select id="tt-period">${PERIODS.map((days) => `<option value="${days}">${days} дн.</option>`).join("")}</select></label><label>Источник <select id="tt-source"><option value="all">Все</option><option value="message">Сообщения</option><option value="resolver">Resolver</option><option value="indexer">Indexer</option></select></label><label>Профиль / модель <select id="tt-profile"></select></label></div><div class="tt-pricing"><label>Режим <select id="tt-mode" disabled><option value="perPrice">Цена за 1M токенов</option><option value="perToken">Коэффициент</option></select></label><label class="tt-currency-field">Валюта <select id="tt-currency"><option value="RUB">Рубли (RUB)</option><option value="USD">Доллары (USD)</option><option value="CNY">Юани (CNY)</option></select></label><label><span class="tt-rate-label">Цена input за 1M</span> <input id="tt-input-rate" type="number" min="0" step="any" disabled /></label><label><span class="tt-output-label">Цена output за 1M</span> <input id="tt-output-rate" type="number" min="0" step="any" disabled /></label></div><p id="tt-pricing-hint" class="tt-empty">Выберите профиль или модель, чтобы настроить расчёт.</p><div class="tt-table-wrap"><table class="tt-table"><thead><tr><th>Дата</th><th>Источник</th><th>Модель</th><th>Input</th><th>Output</th><th id="tt-cost-heading">Стоимость</th></tr></thead><tbody id="tt-body"></tbody></table></div><div class="tt-footer"><strong id="tt-total"></strong><button id="tt-clear" class="menu_button" type="button">Очистить данные</button></div></div>`);
    const $container = $(container);
    $container.on("change", "#tt-period", function () { state.period = Number($(this).val()); render(container); });
    $container.on("change", "#tt-source", function () { state.source = $(this).val(); render(container); });
    $container.on("change", "#tt-profile", function () { state.profileKey = $(this).val(); render(container); });
    $container.on("change", "#tt-mode, #tt-currency, #tt-input-rate, #tt-output-rate", () => {
        if (state.profileKey === "all") return;
        const config = trackerSettings();
        const pricing = config.pricingByProfile[state.profileKey] ||= { label: knownProfiles(config).find(([key]) => key === state.profileKey)?.[1] || state.profileKey };
        pricing.mode = $container.find("#tt-mode").val();
        pricing.currency = $container.find("#tt-currency").val();
        pricing.inputRate = Number($container.find("#tt-input-rate").val()) || 0;
        pricing.outputRate = Number($container.find("#tt-output-rate").val()) || 0;
        saveSettings();
        render(container);
    });
    $container.on("click", "#tt-clear", () => {
        if (!confirm("Очистить все сохранённые данные счётчика токенов?")) return;
        const config = trackerSettings();
        config.records = [];
        config.dailyAggregates = [];
        saveSettings();
        render(container);
    });
    render(container);
}

export function onShow(container) {
    render(container);
}
