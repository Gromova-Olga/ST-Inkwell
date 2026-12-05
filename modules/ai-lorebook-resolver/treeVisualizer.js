import { escapeHtml } from "../../shared/utils.js";
import { t } from "../../core/i18n.js";
import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { getCanonicalEntry } from "./suppression.js";
import { buildTreeLayout, getTreeStatistics, getTreeViewState, toggleCollapsed } from "./treeVisualizerCore.js";
import { findNodeById } from "./treeCore.js";

const ROW_HEIGHT = 112;
const DEPTH_WIDTH = 286;
const NODE_WIDTH = 258;
const NODE_HEIGHT = 82;

function graphLabel(label) {
    const words = String(label || "").trim().split(/\s+/).filter(Boolean);
    const lines = ["", ""];
    for (const word of words) {
        const line = lines[0].length <= lines[1].length ? 0 : 1;
        if ((lines[line] ? `${lines[line]} ${word}` : word).length <= 28) lines[line] = lines[line] ? `${lines[line]} ${word}` : word;
        else if (!lines[1]) lines[1] = word;
        else {
            lines[1] = `${lines[1].slice(0, 25)}...`;
            break;
        }
    }
    return lines.filter(Boolean);
}

function highlightedLabel(label, query) {
    const value = String(label || "");
    if (!query) return escapeHtml(value);
    const index = value.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
    if (index < 0) return escapeHtml(value);
    return `${escapeHtml(value.slice(0, index))}<mark>${escapeHtml(value.slice(index, index + query.length))}</mark>${escapeHtml(value.slice(index + query.length))}`;
}

function isMobile() {
    return window.matchMedia("(max-width: 768px)").matches;
}

export function renderTreeVisualizer(container, tree) {
    const state = getTreeViewState(tree);
    if (state !== "ready" && state !== "stale") {
        $(container).html(`<div class="alr-tree-empty">${escapeHtml(t(`resolver.visualizer_${state}`))}</div>`);
        return;
    }

    const statistics = getTreeStatistics(tree);
    let collapsed = new Set();
    let selectedNodeId = null;
    let viewMode = getSettings().aiLorebookResolver.treeVisualizerViewMode;
    if (viewMode !== "graph" && viewMode !== "list") viewMode = isMobile() ? "list" : "graph";
    let scale = 1;
    let translate = { x: 24, y: 32 };
    let drag = null;
    let search = "";
    let contentSize = { width: 700, height: 260 };

    const renderDrawer = () => {
        if (!selectedNodeId) return "";
        const node = findNodeById(tree.nodes, selectedNodeId);
        if (!node) return "";
        const references = (node.references || []).map((reference) => `<button class="alr-tree-reference" type="button" data-book="${escapeHtml(reference.lorebook)}" data-uid="${escapeHtml(reference.uid)}"><strong>${escapeHtml(reference.title || `#${reference.uid}`)}</strong><span>${escapeHtml(reference.lorebook)} · ${t("resolver.uid")} ${escapeHtml(reference.uid)}</span>${reference.summary ? `<small>${escapeHtml(reference.summary)}</small>` : ""}</button>`).join("");
        return `<div class="alr-tree-drawer-backdrop" data-tree-drawer-close></div><aside class="alr-tree-drawer" aria-label="${escapeHtml(t("resolver.node_details"))}"><header><div><span>${escapeHtml(t("resolver.node_details"))}</span><h3>${escapeHtml(node.label)}</h3></div><button class="alr-tree-drawer-close" type="button" data-tree-drawer-close aria-label="${escapeHtml(t("common.close"))}">✕</button></header><div class="alr-tree-drawer-content">${node.description ? `<p>${escapeHtml(node.description)}</p>` : ""}<div class="alr-tree-drawer-meta"><span>${(node.children || []).length} ${escapeHtml(t("resolver.children"))}</span><span>${(node.references || []).length} ${escapeHtml(t("resolver.references"))}</span></div><h4>${escapeHtml(t("resolver.references"))}</h4><div class="alr-tree-references">${references || `<p class="alr-tree-no-references">${escapeHtml(t("resolver.no_references"))}</p>`}</div><div class="alr-tree-preview"></div></div></aside>`;
    };

    const renderListNode = (node, depth = 0) => {
        const children = node.children || [];
        const haystack = `${node.label || ""} ${node.description || ""}`.toLocaleLowerCase();
        const matches = !search || haystack.includes(search.toLocaleLowerCase()) || children.some((child) => treeMatches(child));
        if (!matches) return "";
        const expanded = search || !collapsed.has(node.id);
        const meta = `<span class="alr-tree-count">${(node.references || []).length} ${escapeHtml(t("resolver.entries"))}</span>${children.length ? `<span class="alr-tree-count">${children.length} ${escapeHtml(t("resolver.children"))}</span>` : ""}`;
        return `<li class="alr-tree-list-node" style="--alr-tree-depth:${depth}"><div class="alr-tree-list-row">${children.length ? `<button class="alr-tree-list-toggle" type="button" data-tree-toggle="${escapeHtml(node.id)}" aria-expanded="${expanded}">${expanded ? "▾" : "▸"}</button>` : "<span class=\"alr-tree-list-spacer\"></span>"}<button class="alr-tree-list-label" type="button" data-tree-node="${escapeHtml(node.id)}">${highlightedLabel(node.label, search)}</button><div class="alr-tree-list-meta">${meta}</div><button class="alr-tree-list-details" type="button" data-tree-node="${escapeHtml(node.id)}" aria-label="${escapeHtml(t("resolver.open_details"))}">i</button></div>${children.length && expanded ? `<ul>${children.map((child) => renderListNode(child, depth + 1)).join("")}</ul>` : ""}</li>`;
    };
    const treeMatches = (node) => {
        const query = search.toLocaleLowerCase();
        return `${node.label || ""} ${node.description || ""}`.toLocaleLowerCase().includes(query) || (node.children || []).some(treeMatches);
    };
    const render = () => {
        const layout = buildTreeLayout(tree, collapsed);
        const width = Math.max(720, (Math.max(0, ...layout.map((node) => node.depth)) + 1) * DEPTH_WIDTH + 86);
        const height = Math.max(300, layout.length * ROW_HEIGHT + 76);
        contentSize = { width, height };
        const byId = new Map(layout.map((node) => [node.id, node]));
        const lines = layout.filter((node) => node.parentId).map((node) => {
            const parent = byId.get(node.parentId);
            if (!parent) return "";
            const x1 = parent.depth * DEPTH_WIDTH + NODE_WIDTH;
            const y1 = parent.row * ROW_HEIGHT + NODE_HEIGHT / 2;
            const x2 = node.depth * DEPTH_WIDTH;
            const y2 = node.row * ROW_HEIGHT + NODE_HEIGHT / 2;
            const bend = Math.max(42, (x2 - x1) * 0.48);
            return `<path class="alr-tree-link" d="M ${x1} ${y1} C ${x1 + bend} ${y1}, ${x2 - bend} ${y2}, ${x2} ${y2}" />`;
        }).join("");
        const nodes = layout.map((node) => {
            const x = node.depth * DEPTH_WIDTH;
            const y = node.row * ROW_HEIGHT;
            const count = (node.references || []).length;
            const lines = graphLabel(node.label).map((line, index) => `<tspan x="14" dy="${index ? 17 : 0}">${escapeHtml(line)}</tspan>`).join("");
            return `<g class="alr-tree-node${selectedNodeId === node.id ? " is-selected" : ""}" data-node-id="${escapeHtml(node.id)}" transform="translate(${x},${y})"><title>${escapeHtml(node.label)}</title>
                <rect width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="9" />
                <text class="alr-tree-label" x="14" y="24">${lines}</text>
                <text class="alr-tree-meta" x="14" y="68">${count} ${escapeHtml(t("resolver.entries"))}${node.hasChildren ? ` · ${node.children.length} ${escapeHtml(t("resolver.children"))}` : ""}</text>
                ${node.hasChildren ? `<text class="alr-tree-toggle" x="238" y="28">${collapsed.has(node.id) ? "+" : "−"}</text>` : ""}
            </g>`;
        }).join("");
        $(container).html(`
            <div class="alr-tree-toolbar"><div class="alr-tree-view-switch" role="tablist"><button type="button" class="${viewMode === "graph" ? "is-active" : ""}" data-tree-view="graph" role="tab" aria-selected="${viewMode === "graph"}">${escapeHtml(t("resolver.view_graph"))}</button><button type="button" class="${viewMode === "list" ? "is-active" : ""}" data-tree-view="list" role="tab" aria-selected="${viewMode === "list"}">${escapeHtml(t("resolver.view_list"))}</button></div>
                ${viewMode === "graph" ? `<div class="alr-tree-canvas-actions"><button class="menu_button" type="button" data-tree-action="zoom-in">${escapeHtml(t("resolver.zoom_in"))}</button><button class="menu_button" type="button" data-tree-action="zoom-out">${escapeHtml(t("resolver.zoom_out"))}</button><button class="menu_button" type="button" data-tree-action="reset">${escapeHtml(t("resolver.reset"))}</button><button class="menu_button" type="button" data-tree-action="fit">${escapeHtml(t("resolver.fit"))}</button></div>` : ""}
            </div>
            <div class="alr-tree-stats">${t("resolver.source_entries")}: ${statistics.sourceEntryCount} | ${t("resolver.covered_entries")}: ${statistics.coveredEntryCount} | ${t("resolver.tree_nodes")}: ${statistics.nodeCount}</div>
            ${state === "stale" ? `<div class="alr-tree-banner">${t("resolver.tree_stale_hint")}</div>` : ""}
            ${viewMode === "graph" ? `<div class="alr-tree-canvas"><svg viewBox="0 0 ${width} ${height}" width="100%" height="100%"><g class="alr-tree-transform" transform="translate(${translate.x} ${translate.y}) scale(${scale})">${lines}${nodes}</g></svg></div>` : `<div class="alr-tree-outline"><label class="alr-tree-search"><span>${escapeHtml(t("common.search"))}</span><input type="search" value="${escapeHtml(search)}" placeholder="${escapeHtml(t("resolver.search_tree"))}" autocomplete="off"></label><ul class="alr-tree-list">${(tree.nodes || []).map((node) => renderListNode(node)).join("")}</ul></div>`}
            ${renderDrawer()}
        `);
        bindEvents();
    };
    const showDetails = (nodeId) => {
        selectedNodeId = nodeId;
        render();
    };
    const bindReferenceEvents = () => {
        $(container).find(".alr-tree-reference").on("click", async function () {
            const lorebook = $(this).data("book");
            const uid = $(this).data("uid");
            const entry = await getCanonicalEntry(lorebook, uid);
            $(container).find(".alr-tree-preview").html(entry ? `<strong>${t("resolver.canonical_entry")}</strong><br>${t("resolver.lorebook")}: ${escapeHtml(lorebook)}<br>${t("resolver.uid")}: ${escapeHtml(uid)}<pre>${escapeHtml(entry.content || "")}</pre>` : `<em>${t("resolver.canonical_missing")}</em>`);
        });
    };
    const bindEvents = () => {
        const $canvas = $(container).find(".alr-tree-canvas");
        bindReferenceEvents();
        $(container).find("[data-tree-view]").on("click", function () {
            viewMode = $(this).data("tree-view");
            getSettings().aiLorebookResolver.treeVisualizerViewMode = viewMode;
            saveSettings();
            render();
        });
        $(container).find("[data-tree-drawer-close]").on("click", () => { selectedNodeId = null; render(); });
        $(container).find("[data-tree-toggle]").on("click", function () {
            collapsed = toggleCollapsed(collapsed, $(this).data("tree-toggle"), false, tree);
            render();
        });
        $(container).find("[data-tree-node]").on("click", function () { showDetails($(this).data("tree-node")); });
        $(container).find(".alr-tree-search input").on("input", function () {
            search = $(this).val().trim();
            render();
            const input = $(container).find(".alr-tree-search input");
            input.trigger("focus");
            input[0]?.setSelectionRange(search.length, search.length);
        });
        $(container).find("[data-tree-action]").on("click", function (event) {
            event.preventDefault();
            const action = $(this).data("tree-action");
            if (action === "zoom-in") scale = Math.min(2.5, scale * 1.2);
            if (action === "zoom-out") scale = Math.max(0.35, scale / 1.2);
            if (action === "reset") { scale = 1; translate = { x: 24, y: 32 }; }
            if (action === "fit") {
                const canvas = $canvas[0];
                scale = canvas ? Math.max(0.35, Math.min(1, Math.min(canvas.clientWidth / contentSize.width, canvas.clientHeight / contentSize.height) * 0.92)) : 1;
                translate = { x: 24, y: 32 };
            }
            render();
        });
        const updateTransform = () => $(container).find(".alr-tree-transform").attr("transform", `translate(${translate.x} ${translate.y}) scale(${scale})`);
        const pointScale = () => contentSize.width / Math.max(1, $canvas[0]?.getBoundingClientRect().width || contentSize.width);
        $canvas.on("wheel", (event) => {
            event.preventDefault();
            scale = Math.max(0.35, Math.min(2.5, scale * (event.originalEvent.deltaY < 0 ? 1.1 : 0.9)));
            updateTransform();
        }).on("mousedown", (event) => {
            if ($(event.target).closest(".alr-tree-node").length) return;
            drag = { x: event.clientX, y: event.clientY, tx: translate.x, ty: translate.y };
        }).on("mousemove", (event) => {
            if (!drag) return;
            const multiplier = pointScale();
            translate = { x: drag.tx + (event.clientX - drag.x) * multiplier, y: drag.ty + (event.clientY - drag.y) * multiplier };
            updateTransform();
        }).on("mouseup mouseleave", () => { drag = null; });
        let touch = null;
        $canvas.on("touchstart", (event) => {
            const touches = event.originalEvent.touches;
            if (touches.length === 2) {
                const [a, b] = touches;
                touch = { type: "pinch", distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), scale };
            } else if (!$(event.target).closest(".alr-tree-node").length) {
                touch = { type: "pan", x: touches[0].clientX, y: touches[0].clientY, tx: translate.x, ty: translate.y };
            }
        }).on("touchmove", (event) => {
            if (!touch) return;
            event.preventDefault();
            const touches = event.originalEvent.touches;
            if (touch.type === "pinch" && touches.length === 2) {
                const [a, b] = touches;
                scale = Math.max(0.35, Math.min(2.5, touch.scale * (Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / touch.distance)));
            } else if (touch.type === "pan" && touches.length === 1) {
                const multiplier = pointScale();
                translate = { x: touch.tx + (touches[0].clientX - touch.x) * multiplier, y: touch.ty + (touches[0].clientY - touch.y) * multiplier };
            }
            updateTransform();
        }).on("touchend touchcancel", () => { touch = null; });
        $(container).find(".alr-tree-node").on("click", function (event) {
            event.stopPropagation();
            const nodeId = $(this).data("node-id");
            if (event.shiftKey) collapsed = toggleCollapsed(collapsed, nodeId, true, tree);
            else if ($(event.target).hasClass("alr-tree-toggle")) collapsed = toggleCollapsed(collapsed, nodeId, false, tree);
            else showDetails(nodeId);
            if ($(event.target).hasClass("alr-tree-toggle") || event.shiftKey) render();
        });
    };
    render();
}
