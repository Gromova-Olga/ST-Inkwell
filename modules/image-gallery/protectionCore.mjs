function getChatRefs(imageFileName, usedInChatIndex) {
    if (!(usedInChatIndex instanceof Map)) return [];
    const refs = usedInChatIndex.get(imageFileName);
    return Array.isArray(refs) ? refs : [];
}

export function getProtectionStatusForFavorites(imageFileName, favorites, usedInChatIndex) {
    const chatRefs = getChatRefs(imageFileName, usedInChatIndex);
    const reasons = [];
    if (favorites?.has(imageFileName)) reasons.push("favorite");
    if (chatRefs.length > 0) reasons.push("in_chat");

    return {
        protected: reasons.length > 0,
        reasons,
        chatRefs,
    };
}

/**
 * Evaluates one deletion without changing files or settings. The caller must
 * explicitly pass both acknowledgements required by the current protection.
 */
export function evaluateImageDeletion(imageFileName, favorites, usedInChatIndex, {
    removeFavorite = false,
    confirmInChat = false,
} = {}) {
    const status = getProtectionStatusForFavorites(imageFileName, favorites, usedInChatIndex);
    const requiresFavoriteRemoval = status.reasons.includes("favorite") && !removeFavorite;
    const requiresInChatConfirmation = status.reasons.includes("in_chat") && !confirmInChat;

    return {
        allowed: !requiresFavoriteRemoval && !requiresInChatConfirmation,
        status,
        requiresFavoriteRemoval,
        requiresInChatConfirmation,
    };
}

export function guardBulkImageDeletion(imageFileNames, favorites, usedInChatIndex) {
    const deletable = [];
    const blocked = [];
    for (const file of imageFileNames || []) {
        const status = getProtectionStatusForFavorites(file, favorites, usedInChatIndex);
        if (status.protected) blocked.push({ file, reasons: status.reasons });
        else deletable.push(file);
    }
    return { deletable, blocked };
}
