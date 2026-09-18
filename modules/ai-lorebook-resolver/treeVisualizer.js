import { escapeHtml } from "../../shared/utils.js";
import { t } from "../../core/i18n.js";
import { getCanonicalEntry } from "./suppression.js";
import { buildTreeLayout, getTreeStatistics, getTreeViewState, toggleCollapsed } from "./treeVisualizerCore.js";

const ROW_HEIGHT = 88;
const DEPTH_WIDTH = 250;

export function renderTreeVisualizer(container, tree) {
    const state = getTreeViewState(tree);
    if (state !== "ready" && state !== "stale") {
        $(container).html(`<div class="alr-tree-empty">${escapeHtml(t(`resolver.visualizer_${state}`))}</div>`);
        return;
    }

    const statistics = getTreeStatistics(tree);
    let collapsed = new Set();
    let scale = 1;
    let translate = { x: 24, y: 32 };
    let drag = null;
    const render = () => {
        const layout = buildTreeLayout(tree, collapsed);
        const width = Math.max(700, (Math.max(0, ...layout.map((node) => node.depth)) + 1) * DEPTH_WIDTH + 100);
        const height = Math.max(260, layout.length * ROW_HEIGHT + 80);
        const byId = new Map(layout.map((node) => [node.id, node]));
        const lines = layout.filter((node) => node.parentId).map((node) => {
            const parent = byId.get(node.parentId);
            if (!parent) return "";
            const x1 = parent.depth * DEPTH_WIDTH + 190;
            const y1 = parent.row * ROW_HEIGHT + 40;
            const x2 = node.depth * DEPTH_WIDTH + 10;
            const y2 = node.row * ROW_HEIGHT + 40;
            return `<path class="alr-tree-link" d="M ${x1} ${y1} C ${x1 + 35} ${y1}, ${x2 - 35} ${y2}, ${x2} ${y2}" />`;
        }).join("");
        const nodes = layout.map((node) => {
            const x = node.depth * DEPTH_WIDTH;
            const y = node.row * ROW_HEIGHT;
            const count = (node.references || []).length;
            const childLabel = node.hasChildren ? ` ${node.children.length} ${t("resolver.children")}` : "";
            
            // Обрезаем длинный текст, чтобы он не вылезал за границы квадрата
            const displayLabel = node.label.length > 21 ? node.label.slice(0, 20) + "…" : node.label;

            return `<g class="alr-tree-node" data-node-id="${escapeHtml(node.id)}" transform="translate(${x},${y})">
                <rect width="200" height="64" rx="8" />
                <text class="alr-tree-label" x="12" y="23">${escapeHtml(displayLabel)}</text>
                <text class="alr-tree-meta" x="12" y="46">${count} ${t("resolver.references")}${escapeHtml(childLabel)}</text>
                ${node.hasChildren ? `<text class="alr-tree-toggle" x="184" y="23">${collapsed.has(node.id) ? "+" : "−"}</text>` : ""}
            </g>`;
        }).join("");
        $(container).html(`
            <div class="alr-tree-toolbar">
                <button class="menu_button" type="button" data-tree-action="zoom-in">${t("resolver.zoom_in")}</button>
                <button class="menu_button" type="button" data-tree-action="zoom-out">${t("resolver.zoom_out")}</button>
                <button class="menu_button" type="button" data-tree-action="reset">${t("resolver.reset")}</button>
                <button class="menu_button" type="button" data-tree-action="fit">${t("resolver.fit")}</button>
                <button class="menu_button" type="button" data-tree-action="center">${t("resolver.center")}</button>
            </div>
            <div class="alr-tree-stats">${t("resolver.source_entries")}: ${statistics.sourceEntryCount} | ${t("resolver.covered_entries")}: ${statistics.coveredEntryCount} | ${t("resolver.tree_nodes")}: ${statistics.nodeCount}</div>
            ${state === "stale" ? `<div class="alr-tree-banner">${t("resolver.tree_stale_hint")}</div>` : ""}
            <div class="alr-tree-canvas"><svg viewBox="0 0 ${width} ${height}" width="100%" height="100%"><g class="alr-tree-transform" transform="translate(${translate.x} ${translate.y}) scale(${scale})">${lines}${nodes}</g></svg></div>
            <div class="alr-tree-details">${t("resolver.node_details")}: ${t("resolver.select_node")}</div>
        `);
        bindEvents();
    };
    const showDetails = async (nodeId) => {
        const node = findNode(tree.nodes, nodeId);
        if (!node) return;
        const references = (node.references || []).map((reference) => `<li class="alr-tree-reference" data-book="${escapeHtml(reference.lorebook)}" data-uid="${escapeHtml(reference.uid)}"><strong>${escapeHtml(reference.title || `#${reference.uid}`)}</strong><br><span style="opacity:.6;font-size:.85em;">${escapeHtml(reference.lorebook)} · ${t("resolver.uid")} ${escapeHtml(reference.uid)}</span>${reference.summary ? `<br><span style="opacity:.85;">${escapeHtml(reference.summary)}</span>` : ""}</li>`).join("");
        $(container).find(".alr-tree-details").html(`<strong>${t("resolver.node_details")}</strong><br><strong>${escapeHtml(node.label)}</strong><br>${escapeHtml(node.description || "")}<br>${t("resolver.children")}: ${(node.children || []).length}<br><strong>${t("resolver.references")}</strong><ul>${references || `<li>${t("resolver.no_references")}</li>`}</ul><div class="alr-tree-preview"></div>`);
        $(container).find(".alr-tree-reference").on("click", async function () {
            const lorebook = $(this).data("book");
            const uid = $(this).data("uid");
            const entry = await getCanonicalEntry(lorebook, uid);
            $(container).find(".alr-tree-preview").html(entry ? `<strong>${t("resolver.canonical_entry")}</strong><br>${t("resolver.lorebook")}: ${escapeHtml(lorebook)}<br>${t("resolver.uid")}: ${escapeHtml(uid)}<pre>${escapeHtml(entry.content || "")}</pre>` : `<em>${t("resolver.canonical_missing")}</em>`);
        });
    };
    const bindEvents = () => {
        const $canvas = $(container).find(".alr-tree-canvas");
        $(container).find("[data-tree-action]").on("click", function (event) {
            event.preventDefault();
            const action = $(this).data("tree-action");
            if (action === "zoom-in") scale = Math.min(2.5, scale * 1.2);
            if (action === "zoom-out") scale = Math.max(0.35, scale / 1.2);
            if (action === "reset") { scale = 1; translate = { x: 24, y: 32 }; }
            if (action === "fit") { scale = 0.8; translate = { x: 24, y: 32 }; }
            if (action === "center") translate = { x: 24, y: 32 };
            render();
        });
        $canvas.on("wheel", (event) => {
            event.preventDefault();
            scale = Math.max(0.35, Math.min(2.5, scale * (event.originalEvent.deltaY < 0 ? 1.1 : 0.9)));
            render();
        }).on("mousedown", (event) => {
            if ($(event.target).closest(".alr-tree-node").length) return;
            drag = { x: event.clientX, y: event.clientY, tx: translate.x, ty: translate.y };
        }).on("mousemove", (event) => {
            if (!drag) return;
            translate = { x: drag.tx + event.clientX - drag.x, y: drag.ty + event.clientY - drag.y };
            $(container).find(".alr-tree-transform").attr("transform", `translate(${translate.x} ${translate.y}) scale(${scale})`);
        }).on("mouseup mouseleave", () => { drag = null; });
        $(container).find(".alr-tree-node").on("click", function (event) {
            event.stopPropagation();
            const nodeId = $(this).data("node-id");
            if (event.shiftKey) collapsed = toggleCollapsed(collapsed, nodeId, true, tree);
            else if ($(event.target).hasClass("alr-tree-toggle")) collapsed = toggleCollapsed(collapsed, nodeId, false, tree);
            else void showDetails(nodeId);
            if ($(event.target).hasClass("alr-tree-toggle") || event.shiftKey) render();
        });
    };
    render();
}

function findNode(nodes, id) {
    for (const node of nodes || []) {
        if (node.id === id) return node;
        const found = findNode(node.children, id);
        if (found) return found;
    }
    return null;
}
