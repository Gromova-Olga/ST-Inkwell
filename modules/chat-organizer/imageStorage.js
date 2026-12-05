const PREFIX = "st-inkwell:chat-organizer:image:";
const REFERENCE_PREFIX = "co-image:";

function storageKey(id) { return `${PREFIX}${id}`; }

export function saveUploadedImage(dataUrl) {
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    localStorage.setItem(storageKey(id), dataUrl);
    return `${REFERENCE_PREFIX}${id}`;
}

export function resolveImage(value) {
    if (!value) return "";
    if (!value.startsWith(REFERENCE_PREFIX)) return value;
    return localStorage.getItem(storageKey(value.slice(REFERENCE_PREFIX.length)) || "") || "";
}

export function deleteUploadedImage(value) {
    if (value?.startsWith(REFERENCE_PREFIX)) localStorage.removeItem(storageKey(value.slice(REFERENCE_PREFIX.length)));
}

export function moveLegacyImage(value) {
    return value?.startsWith("data:image/") ? saveUploadedImage(value) : value;
}

export function collectUploadedImages(settings) {
    const images = {};
    ["chatImages", "folderImages", "folderBgImages"].forEach((name) => Object.values(settings[name] || {}).forEach((value) => {
        if (!value?.startsWith(REFERENCE_PREFIX)) return;
        const id = value.slice(REFERENCE_PREFIX.length);
        const dataUrl = localStorage.getItem(storageKey(id));
        if (dataUrl) images[id] = dataUrl;
    }));
    return images;
}

export function restoreUploadedImages(images) {
    Object.entries(images || {}).forEach(([id, dataUrl]) => {
        if (typeof dataUrl === "string" && dataUrl.startsWith("data:image/")) localStorage.setItem(storageKey(id), dataUrl);
    });
}
