export function getNextPrefixNumberFromEntries(entries, prefixType) {
    const escapedPrefix = String(prefixType).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const titlePattern = new RegExp(`^${escapedPrefix}\\s+(\\d+)(?:\\s*(?::|-|—)\\s*.*|\\s*)$`);
    let maxNumber = 0;

    for (const entry of Object.values(entries || {})) {
        const match = String(entry?.comment || "").match(titlePattern);
        if (match) maxNumber = Math.max(maxNumber, Number(match[1]));
    }

    return maxNumber + 1;
}
