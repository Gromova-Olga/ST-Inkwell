const PREVIEW_LENGTH = 80;

export function getActiveSwipeId(message, onWarning = console.warn) {
    const swipes = message?.swipes;
    if (!Array.isArray(swipes) || swipes.length === 0) return null;

    const requested = Number.isInteger(message.swipe_id) ? message.swipe_id : 0;
    if (requested >= 0 && requested < swipes.length) return requested;

    const activeSwipeId = swipes.length - 1;
    onWarning?.(`[ST-Inkwell Cleaning] Invalid swipe_id ${message.swipe_id}; using last swipe ${activeSwipeId}.`);
    return activeSwipeId;
}

function preview(text) {
    return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, PREVIEW_LENGTH);
}

export function scanMessagesForSwipes(messages, onWarning) {
    if (!Array.isArray(messages)) return [];
    return messages.flatMap((message, messageIndex) => {
        if (!Array.isArray(message?.swipes) || message.swipes.length <= 1) return [];
        const activeSwipeId = getActiveSwipeId(message, onWarning);
        return [{
            messageIndex,
            activeSwipeId,
            totalSwipes: message.swipes.length,
            swipePreviews: message.swipes.map((text, index) => ({
                index,
                textPreview: preview(text),
                isActive: index === activeSwipeId,
            })),
        }];
    });
}

function selectedIndexes(total, activeSwipeId, mode, lastN, removeIndexes) {
    if (mode === "active") return new Set([activeSwipeId]);
    if (mode === "last") {
        const count = Math.max(1, Math.trunc(Number(lastN) || 1));
        const keep = new Set(Array.from({ length: Math.min(count, total) }, (_, index) => total - 1 - index));
        keep.add(activeSwipeId);
        return keep;
    }
    if (mode === "manual") {
        const remove = new Set(removeIndexes || []);
        remove.delete(activeSwipeId);
        return new Set(Array.from({ length: total }, (_, index) => index).filter((index) => !remove.has(index)));
    }
    throw new Error(`Unknown swipe cleanup mode: ${mode}`);
}

function synchronizedSwipeArrays(message, total) {
    return Object.keys(message).filter((key) => key !== "swipes" && /^swipe_/i.test(key) && Array.isArray(message[key]) && message[key].length === total);
}

export function cleanMessageSwipes(message, options, onWarning) {
    if (!Array.isArray(message?.swipes) || message.swipes.length <= 1) return { message, removedSwipes: 0, freedCharacters: 0 };

    const activeSwipeId = getActiveSwipeId(message, onWarning);
    const keep = selectedIndexes(message.swipes.length, activeSwipeId, options.mode, options.lastN, options.removeIndexes);
    if (keep.size === message.swipes.length) return { message, removedSwipes: 0, freedCharacters: 0 };

    const beforeSize = JSON.stringify(message).length;
    const indexes = [...keep].sort((a, b) => a - b);
    const cleaned = { ...message, swipes: indexes.map((index) => message.swipes[index]) };
    for (const key of synchronizedSwipeArrays(message, message.swipes.length)) cleaned[key] = indexes.map((index) => message[key][index]);
    cleaned.swipe_id = indexes.indexOf(activeSwipeId);
    cleaned.mes = message.swipes[activeSwipeId];

    return {
        message: cleaned,
        removedSwipes: message.swipes.length - indexes.length,
        freedCharacters: Math.max(0, beforeSize - JSON.stringify(cleaned).length),
    };
}

export function cleanChatSwipes(messages, options, onWarning) {
    let messagesAffected = 0;
    let swipesRemoved = 0;
    let freedCharacters = 0;
    const cleanedMessages = (messages || []).map((message, messageIndex) => {
        const removeIndexes = options.manualRemovals?.[messageIndex] ?? options.manualRemovals?.get?.(messageIndex);
        const result = cleanMessageSwipes(message, { ...options, removeIndexes }, onWarning);
        if (result.removedSwipes) {
            messagesAffected++;
            swipesRemoved += result.removedSwipes;
            freedCharacters += result.freedCharacters;
        }
        return result.message;
    });
    return { messages: cleanedMessages, messagesAffected, swipesRemoved, freedCharacters };
}
