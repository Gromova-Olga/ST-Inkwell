function referenceKey(lorebook, uid) {
    return `${lorebook}\u0000${String(uid)}`;
}

function getTreeReferenceDetails(tree) {
    const details = new Map();
    function visit(node) {
        for (const reference of node.references || []) {
            details.set(referenceKey(reference.lorebook, reference.uid), {
                title: node.label || reference.title || "",
                summary: reference.summary || node.description || "",
            });
        }
        for (const child of node.children || []) visit(child);
    }
    for (const node of tree?.nodes || []) visit(node);
    return details;
}

export function createLastResolverResult(mode, entries, tree = null) {
    const treeDetails = mode === "loreTree" ? getTreeReferenceDetails(tree) : null;
    const seen = new Set();
    return entries.flatMap(({ lorebook, entry }) => {
        const key = referenceKey(lorebook, entry.uid);
        if (seen.has(key)) return [];
        seen.add(key);
        const details = treeDetails?.get(referenceKey(lorebook, entry.uid));
        return [{
            lorebook,
            uid: entry.uid,
            title: details?.title || entry.comment || "",
            summary: details?.summary || "",
        }];
    });
}

export function createLastResolverResultStore() {
    const resultsByChatId = new Map();
    return {
        get(chatId) {
            return resultsByChatId.get(chatId) || [];
        },
        save(chatId, result) {
            if (!chatId) return false;
            resultsByChatId.set(chatId, result);
            return true;
        },
    };
}

export const lastResolverResultStore = createLastResolverResultStore();
