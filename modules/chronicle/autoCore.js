export function getAutoRange(state, messageCount) {
    const processedUntil = Math.min(Number.isInteger(state.processedUntil) ? state.processedUntil : -1, messageCount - 1);
    const batchSize = Math.max(1, Number.parseInt(state.batchSize, 10) || 30);
    const start = processedUntil + 1;
    const end = start + batchSize - 1;
    return { processedUntil, start, end, ready: start >= 0 && end < messageCount };
}

export function normalizeAutoState(state, messageCount) {
    const processedUntil = Math.min(Number.isInteger(state?.processedUntil) ? state.processedUntil : -1, messageCount - 1);
    return {
        enabled: Boolean(state?.enabled),
        batchSize: Math.max(1, Number.parseInt(state?.batchSize, 10) || 30),
        presetIds: Array.isArray(state?.presetIds) ? state.presetIds : [],
        autoHide: Boolean(state?.autoHide),
        processedUntil,
        status: state?.status || "Готово",
    };
}

export function createAutoRunLock() {
    const processing = new Set();
    return {
        tryStart(chatId) {
            if (processing.has(chatId)) return false;
            processing.add(chatId);
            return true;
        },
        finish(chatId) {
            processing.delete(chatId);
        },
        isProcessing(chatId) {
            return processing.has(chatId);
        },
    };
}
