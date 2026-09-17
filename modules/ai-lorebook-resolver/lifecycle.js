export function createResolverLifecycle() {
    let activeController = null;
    let requestVersion = 0;

    // Раньше здесь был общий boolean-флаг "был стоп во время резолвера".
    // Проблема: он не привязан к конкретной попытке генерации, поэтому
    // стоп на генерации A мог по случайному стечению таймингов погасить
    // совсем другую, уже следующую попытку (например, свайп B).
    // Вместо boolean — id попытки: помечаем, НА КАКОЙ ИМЕННО попытке
    // был нажат Stop, и абортим в интерсепторе только если это всё ещё
    // та же самая попытка, а не какая-то более новая.
    let currentAttemptId = 0;
    let stoppedAttemptId = -1;

    return {
        // Вызывается синхронно в самом начале generate_interceptor,
        // до await резолвера — фиксирует новую попытку генерации.
        beginAttempt() {
            currentAttemptId++;
            return currentAttemptId;
        },
        begin(controller) {
            requestVersion++;
            activeController = controller;
            return requestVersion;
        },
        cancelActive({ userStop = false } = {}) {
            if (!activeController) return false;
            if (userStop) stoppedAttemptId = currentAttemptId;
            activeController.abort();
            activeController = null;
            return true;
        },
        finish(controller, version) {
            if (activeController !== controller || requestVersion !== version) return false;
            activeController = null;
            return true;
        },
        resetStopRequest() {
            stoppedAttemptId = -1;
        },
        consumeStopRequest() {
            if (stoppedAttemptId !== currentAttemptId) return false;
            stoppedAttemptId = -1;
            return true;
        },
        hasActiveRequest() {
            return activeController !== null;
        },
    };
}

// installResolverGenerationInterceptor больше не используется — сам
// generate_interceptor теперь собирается прямо в suppression.js, потому
// что ему нужно await'ить injectResolverEntries() напрямую, а не только
// проверять флаг стопа.
