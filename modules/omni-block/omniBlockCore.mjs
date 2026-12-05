export function calculateContextStats(messages, prompt, getTokenCount) {
    const sourceMessages = Array.isArray(messages) ? messages : [];
    const sourcePrompt = Array.isArray(prompt) ? prompt : [];
    const visibleMessages = sourceMessages.filter((message) => message.is_system !== true);
    const hiddenMessages = sourceMessages.filter((message) => message.is_system === true);
    const promptTokens = (item) => getTokenCount(typeof item.content === "string" ? item.content : JSON.stringify(item.content));
    const totalPromptTokens = sourcePrompt.reduce((total, item) => total + promptTokens(item), 0);
    const systemTokens = sourcePrompt.filter((item) => item.role === "system").reduce((total, item) => total + promptTokens(item), 0);
    return {
        totalMessages: sourceMessages.length,
        visibleMessages: visibleMessages.length,
        hiddenMessages: hiddenMessages.length,
        visibleTokens: visibleMessages.reduce((total, message) => total + getTokenCount(message.mes), 0),
        hiddenTokens: hiddenMessages.reduce((total, message) => total + getTokenCount(message.mes), 0),
        totalPromptTokens,
        systemTokens,
    };
}

export function parseMessageRange(value) {
    const range = String(value || "").replace(/\s+/g, "");
    const match = /^(\d+)(?:-(\d+))?$/.exec(range);
    if (!match) return null;
    const start = Number.parseInt(match[1], 10);
    const end = Number.parseInt(match[2] ?? match[1], 10);
    return start <= end ? { range, start, end } : null;
}

export function groupWorldInfoEntries(entries) {
    return (Array.isArray(entries) ? entries : []).reduce((groups, entry) => {
        const world = entry.world || "Без лорбука";
        (groups[world] ||= []).push(entry);
        return groups;
    }, {});
}

export function proxyButtonContent(innerHtml, className) {
    if (String(innerHtml || "").trim()) return String(innerHtml);
    const iconClasses = String(className || "").split(/\s+/).filter((name) => name === "fa-solid" || name === "fa-regular" || name === "fa-brands" || name.startsWith("fa-") && name !== "fa-fw");
    return iconClasses.length ? `<i class="${iconClasses.join(" ")}" aria-hidden="true"></i>` : '<i class="fa-solid fa-circle" aria-hidden="true"></i>';
}
