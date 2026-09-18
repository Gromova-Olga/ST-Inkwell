export function getPresetSaveConfig(preset, fallback = {}) {
    const save = preset?.save || {};
    return {
        lorebook: save.lorebook || "",
        status: save.status || fallback.status || "selective",
        generateKeys: save.generateKeys ?? fallback.generateKeys ?? false,
        prefixType: save.prefixType || "",
        titleMode: save.titleMode === "static" ? "static" : "dynamic",
        staticTitle: save.staticTitle || "",
    };
}

export function getUniqueTitle(title, entries) {
    const existingTitles = new Set(Object.values(entries || {}).map((entry) => entry?.comment));
    let resolvedTitle = title;
    let suffix = 2;
    while (existingTitles.has(resolvedTitle)) resolvedTitle = `${title} ${suffix++}`;
    return resolvedTitle;
}

export function parseChronicleResults(text, presetIds = []) {
    const marker = /^===\s*ENTRY\s*:\s*([^=\n]+?)\s*===$/gim;
    const marked = [];
    let match;
    let lastEnd = 0;
    let currentId = null;

    while ((match = marker.exec(text))) {
        if (currentId !== null) marked.push({ presetId: currentId, text: text.slice(lastEnd, match.index).trim() });
        currentId = match[1].trim();
        lastEnd = marker.lastIndex;
    }
    if (currentId !== null) marked.push({ presetId: currentId, text: text.slice(lastEnd).trim() });

    const rawResults = marked.length
        ? marked.filter(({ presetId }) => presetIds.includes(presetId))
        : text.split(/=== ENTRY BOUNDARY ===/i).map((entry) => entry.trim()).filter(Boolean).map((entry, index) => ({ presetId: presetIds[index] || null, text: entry }));

    return rawResults.map(({ presetId, text: entryText }, index) => {
        const titleMatch = entryText.match(/(?:^|\n)TITLE:\s*(.+)/i) || entryText.match(/1\.\s+Arc\/Event\s+Title:\s*(.+)/i) || entryText.match(/###\s+Memory Book Entry:\s*(.+)/i);
        const keywordsMatch = entryText.match(/(?:^|\n)KEYWORDS:\s*(.+)/i);
        const content = entryText
            .replace(/(?:^|\n)TITLE:\s*.+/i, "")
            .replace(/(?:^|\n)CONTENT:\s*/i, "\n")
            .replace(/(?:^|\n)KEYWORDS:\s*.+/i, "")
            .replace(titleMatch?.[0] === titleMatch?.[1] ? /$^/ : /1\.\s+Arc\/Event\s+Title:\s*.+|###\s+Memory Book Entry:\s*.+/i, "")
            .trim();
        return {
            presetId: presetId || presetIds[index] || null,
            title: titleMatch?.[1]?.trim() || "",
            content,
            keys: keywordsMatch ? keywordsMatch[1].split(",").map((key) => key.trim().replace(/['"*.]/g, "")).filter(Boolean) : [],
        };
    });
}

export function buildMultiPresetPrompt(presets, language) {
    const tasks = presets.map((preset) => {
        const save = getPresetSaveConfig(preset);
        const keysRule = save.generateKeys
            ? "\nInclude a final `KEYWORDS: key 1, key 2` line."
            : "";
        return `[TASK presetId="${preset.id}"]\n${preset.prompt}${keysRule}`;
    }).join("\n\n");
    const rule = language === "ru"
        ? "Верни отдельный блок для КАЖДОГО задания строго в формате:\n=== ENTRY: preset_id ===\nTITLE: отдельное название результата\nCONTENT:\nтекст результата\nНе меняй preset_id."
        : "Return one block for EACH task strictly in this format:\n=== ENTRY: preset_id ===\nTITLE: a result-specific title\nCONTENT:\nresult text\nDo not change preset_id.";
    return `${tasks}\n\n[OUTPUT RULE]\n${rule}`;
}
