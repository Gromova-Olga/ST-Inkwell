export function compareChats(a, b, settings, characterName) {
    const pinnedDifference = Number(Boolean(settings.pinned?.[b.dataFile])) - Number(Boolean(settings.pinned?.[a.dataFile]));
    if (pinnedDifference) return pinnedDifference;
    const mode = settings.folderSort?.[characterName] || "custom";
    if (mode === "alpha") return (settings.chatNames?.[a.dataFile] || a.originalName).localeCompare(settings.chatNames?.[b.dataFile] || b.originalName);
    if (mode === "date") return a.originalIndex - b.originalIndex;
    const order = settings.customOrder?.[characterName] || [];
    const aIndex = order.indexOf(a.dataFile);
    const bIndex = order.indexOf(b.dataFile);
    return aIndex < 0 ? (bIndex < 0 ? a.originalIndex - b.originalIndex : 1) : (bIndex < 0 ? -1 : aIndex - bIndex);
}

export function setPinnedForFiles(pinned, files, value) {
    files.forEach((file) => { pinned[file] = value; });
}

export function parseChatStats(text) {
    const value = String(text || "");
    const messages = value.match(/^\s*(\d+)\s*$/)?.[1] || value.match(/(\d+)\s*(?:\||msgs?|messages?|сообщени[йя])/i)?.[1] || "?";
    const size = value.match(/(\d+(?:[.,]\d+)?\s*[kmg]?b)/i)?.[1] || "";
    return { messages, size };
}

export function clearChatMetadata(settings, dataFile) {
    ["notes", "chatNames", "pinned", "tags", "chatImages"].forEach((name) => delete settings[name]?.[dataFile]);
}

export function clearFolderMetadata(settings, characterName) {
    ["folderColors", "folderImages", "folderSettings", "folderBgImages", "folderOpacity", "folderSort", "customOrder"].forEach((name) => delete settings[name]?.[characterName]);
}
