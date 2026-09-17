export function getTreeViewState(tree) {
    if (!tree) return "missing";
    if (tree.status === "building") return "building";
    if (tree.status === "stale") return "stale";
    if (tree.status === "error") return "error";
    if (tree.status === "ready") return "ready";
    return "error";
}

export function getTreeStatistics(tree) {
    const references = new Set();
    let nodes = 0;
    function visit(node) {
        if (!node) return;
        nodes++;
        for (const reference of node.references || []) {
            references.add(`${reference.lorebook}\u0000${String(reference.uid)}`);
        }
        for (const child of node.children || []) visit(child);
    }
    for (const node of tree?.nodes || []) visit(node);
    return {
        sourceEntryCount: tree?.sourceEntryCount ?? tree?.fingerprint?.sources?.length ?? 0,
        coveredEntryCount: tree?.coveredEntryCount ?? references.size,
        nodeCount: tree?.nodeCount ?? nodes,
    };
}

export function toggleCollapsed(collapsed, nodeId, recursive = false, tree) {
    const next = new Set(collapsed);
    const targets = new Set([nodeId]);
    if (recursive) {
        const collect = (nodes) => {
            for (const node of nodes || []) {
                if (node.id === nodeId) addDescendants(node);
                else collect(node.children);
            }
        };
        const addDescendants = (node) => {
            targets.add(node.id);
            for (const child of node.children || []) addDescendants(child);
        };
        collect(tree?.nodes);
    }
    const shouldCollapse = !next.has(nodeId);
    for (const id of targets) shouldCollapse ? next.add(id) : next.delete(id);
    return next;
}

export function buildTreeLayout(tree, collapsed) {
    const visible = [];
    let row = 0;
    function visit(node, depth, parentId = null) {
        const item = { ...node, depth, row: row++, parentId, hasChildren: (node.children || []).length > 0 };
        visible.push(item);
        if (!collapsed.has(node.id)) {
            for (const child of node.children || []) visit(child, depth + 1, node.id);
        }
    }
    for (const node of tree?.nodes || []) visit(node, 0);
    return visible;
}
