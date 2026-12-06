export function suppressManagedEntries(sourceArrays, managedLorebooks) {
    let removed = 0;
    for (const entries of Object.values(sourceArrays || {})) {
        if (!Array.isArray(entries)) continue;
        for (let index = entries.length - 1; index >= 0; index--) {
            if (managedLorebooks.has(entries[index]?.world) && !isConstantEntry(entries[index])) {
                entries.splice(index, 1);
                removed++;
            }
        }
    }
    return removed;
}

export function isAiManagedEntry(entry) {
    return Boolean(entry && typeof entry === "object" && entry.constant !== true && !entry.disable);
}

export function isConstantEntry(entry) {
    return entry?.constant === true;
}

export function getAiManagedEntrySnapshot(lorebook, worldInfo) {
    return Object.values(worldInfo?.entries || {})
        .filter(isAiManagedEntry)
        .map((entry) => ({ lorebook, entry }));
}

export function getManagedLorebookSet(config) {
    if (!config?.enabled || !Array.isArray(config.managedLorebooks)) return new Set();
    return new Set(config.managedLorebooks.filter((name) => typeof name === "string" && name));
}

export function findCanonicalEntry(worldInfo, uid) {
    return Object.values(worldInfo?.entries || {})
        .find((entry) => String(entry?.uid) === String(uid)) || null;
}

export function formatCanonicalEntries(entries) {
    return entries
        .map(({ lorebook, entry }) => `[Lorebook: ${lorebook} | UID: ${entry.uid}]\n${entry.content}`)
        .join("\n\n");
}

export function createPocRequestState(setPrompt) {
    let version = 0;

    return {
        begin(chatId, context) {
            version++;
            setPrompt("", context);
            return { version, chatId };
        },
        clear(context) {
            version++;
            setPrompt("", context);
        },
        isCurrent(request, chatId) {
            return request.version === version && request.chatId === chatId;
        },
        apply(request, chatId, content, context, placement) {
            if (!this.isCurrent(request, chatId)) return false;
            setPrompt(content, context, placement);
            return true;
        },
    };
}

export function createPocPromptWriter(setExtensionPrompt, promptManagerInjection = null) {
    return (content, placement = {}) => {
        if (promptManagerInjection?.setContent?.(content)) {
            // Remove a fallback injection left by a prior unavailable PM state.
            setExtensionPrompt("st-inkwell-ai-lorebook", "", placement.position ?? 0, placement.depth ?? 0, false, placement.role ?? 0);
            return;
        }

        promptManagerInjection?.clear?.();
        setExtensionPrompt(
            "st-inkwell-ai-lorebook",
            content,
            placement.position ?? 0,
            placement.depth ?? 0,
            false,
            placement.role ?? 0,
        );
    };
}
