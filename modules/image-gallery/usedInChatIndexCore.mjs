const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\))/g;
// Ловит произвольные HTML-блоки вида <img ... src="...">, которые вставляют
// сторонние расширения (например, комикс-генераторы) поверх обычного текста
// сообщения — их src не обязан быть markdown-картинкой.
const HTML_IMG_TAG_RE = /<img\b[^>]*>/gi;
const HTML_IMG_SRC_RE = /\s+src\s*=\s*("([^"]*)"|'([^']*)')/i;

function decodeImageFileName(name) {
    // Пути из HTML-атрибутов (в отличие от markdown) иногда приходят
    // URL-декодированными в одних местах и нет в других — приводим к
    // единому виду, иначе одна и та же картинка не смэтчится сама с собой.
    try {
        return decodeURIComponent(name);
    } catch {
        return name; // некорректная %-последовательность — оставляем как есть
    }
}

function getImageFileName(path) {
    if (typeof path !== "string") return null;
    const cleanPath = path.trim().replace(/[?#].*$/, "").replace(/\\/g, "/");
    if (!cleanPath) return null;
    const name = cleanPath.slice(cleanPath.lastIndexOf("/") + 1);
    return name ? decodeImageFileName(name) : null;
}

function addPath(result, path) {
    const imageFileName = getImageFileName(path);
    if (imageFileName) result.add(imageFileName);
}

function getImageSourcesFromText(text) {
    const sources = new Set();
    if (typeof text !== "string") return sources;

    MARKDOWN_IMAGE_RE.lastIndex = 0;
    let match;
    while ((match = MARKDOWN_IMAGE_RE.exec(text))) sources.add(match[1] ?? match[2]);

    HTML_IMG_TAG_RE.lastIndex = 0;
    let tagMatch;
    while ((tagMatch = HTML_IMG_TAG_RE.exec(text))) {
        const srcMatch = HTML_IMG_SRC_RE.exec(tagMatch[0]);
        if (srcMatch) sources.add(srcMatch[2] ?? srcMatch[3]);
    }

    return sources;
}

export function getImageFileNamesFromText(text) {
    const names = new Set();
    for (const source of getImageSourcesFromText(text)) addPath(names, source);
    return names;
}

// Absolute remote URLs and unqualified relative paths are never evidence of a local match.
export function localImagePath(source, origin = globalThis.location?.origin) {
    if (typeof source !== "string") return null;
    let path = source.trim().replace(/\\/g, "/").replace(/[?#].*$/, "");
    if (/^(?:https?:)?\/\//i.test(path)) {
        try {
            const url = new URL(path, origin);
            if (url.origin !== origin) return null;
            path = url.pathname;
        } catch { return null; }
    }
    path = path.replace(/^\.?\//, "");
    if (!path.startsWith("user/images/")) return null;
    const parts = path.split("/").map(decodeImageFileName);
    if (parts.some((part) => !part || part === "." || part === ".." || /[\\/\u0000-\u001f]/.test(part))) return null;
    return `/${parts.map(encodeURIComponent).join("/")}`;
}

export function imageReferences(index, image) {
    const path = localImagePath(image.path);
    const refs = index?.get(getImageFileName(image.path) ?? image.name) ?? [];
    return {
        exact: path ? refs.filter((ref) => ref.path === path) : [],
        uncertain: refs.filter((ref) => !ref.path),
    };
}

export function getMessageSwipeContents(message) {
    const swipes = Array.isArray(message?.swipes) ? message.swipes : [];
    const id = message?.swipe_id;
    const activeId = Number.isInteger(id) && id >= 0 && id < swipes.length ? id : null;
    const contents = [{ swipeId: activeId ?? (swipes.length ? null : 0), active: activeId !== null ? true : null, text: message?.mes, extra: message?.extra }];

    swipes.forEach((swipe, swipeId) => {
        const text = typeof swipe === "string" ? swipe : swipe?.mes ?? swipe?.text;
        const extra = message.swipe_info?.[swipeId]?.extra ?? swipe?.extra;
        contents.push({ swipeId, active: activeId === null ? null : swipeId === activeId, text, extra });
    });
    return contents;
}

export function indexMessage(indexMap, chatFileName, message, messageIndex) {
    for (const swipe of getMessageSwipeContents(message)) {
        const sources = getImageSourcesFromText(swipe.text);
        sources.add(swipe.extra?.image);
        for (const media of Array.isArray(swipe.extra?.media) ? swipe.extra.media : []) {
            if (media?.type === "image") sources.add(media.url);
        }
        for (const source of sources) {
            if (typeof source !== "string" || /^(?:data|blob):/i.test(source)) continue;
            const imageFileName = getImageFileName(source);
            if (!imageFileName) continue;
            const path = localImagePath(source);
            if (!path && /^(?:https?:)?\/\//i.test(source.trim())) continue;
            const references = indexMap.get(imageFileName) || [];
            // The active message text duplicates its matching entry in swipes.
            if (!references.some((ref) => ref.chatFileName === chatFileName && ref.messageIndex === messageIndex && ref.swipeId === swipe.swipeId && ref.path === path)) {
                references.push({ chatFileName, messageIndex, swipeId: swipe.swipeId, active: swipe.active, path });
                indexMap.set(imageFileName, references);
            }
        }
    }
}
