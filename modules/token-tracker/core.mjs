export const RAW_RECORD_RETENTION_DAYS = 30;
export const AGGREGATE_RETENTION_DAYS = 365;

const DAY_MS = 24 * 60 * 60 * 1000;

const usageAdapters = [
    { input: "prompt_tokens", output: "completion_tokens" },
    { input: "input_tokens", output: "output_tokens" },
    { input: "promptTokenCount", output: "candidatesTokenCount" },
    { input: "inputTokenCount", output: "outputTokenCount" },
];

export function extractUsage(body) {
    const usage = body?.usage || body?.usageMetadata || body?.metadata?.usage;
    if (!usage) return null;
    const adapter = usageAdapters.find(({ input, output }) => usage[input] !== undefined || usage[output] !== undefined);
    if (!adapter) return null;
    const inputTokens = Number(usage[adapter.input]);
    const outputTokens = Number(usage[adapter.output]);
    return { inputTokens: Number.isFinite(inputTokens) ? inputTokens : 0, outputTokens: Number.isFinite(outputTokens) ? outputTokens : 0 };
}

export function isChatCompletionUrl(url) {
    return /\/api\/backends\/chat-completions\/generate(?:[/?#]|$)|\/v1\/chat\/completions(?:[/?#]|$)|\/v1\/messages(?:[/?#]|$)|:generateContent(?:[/?#]|$)/i.test(String(url || ""));
}

export function dayKey(timestamp) {
    return new Date(timestamp).toISOString().slice(0, 10);
}

export function compactTokenData(records = [], dailyAggregates = [], now = Date.now()) {
    const rawCutoff = now - RAW_RECORD_RETENTION_DAYS * DAY_MS;
    const aggregateCutoff = now - AGGREGATE_RETENTION_DAYS * DAY_MS;
    const aggregateByKey = new Map(dailyAggregates
        .filter((record) => Number(record.timestamp) >= aggregateCutoff)
        .map((record) => [`${record.day}\u0000${record.source}\u0000${record.profileKey || ""}`, { ...record }]));
    const currentRecords = [];

    records.forEach((record) => {
        if (Number(record.timestamp) >= rawCutoff) {
            currentRecords.push(record);
            return;
        }
        if (Number(record.timestamp) < aggregateCutoff) return;
        const key = `${dayKey(record.timestamp)}\u0000${record.source}\u0000${record.profileKey || ""}`;
        const aggregate = aggregateByKey.get(key) || { day: dayKey(record.timestamp), source: record.source, profileKey: record.profileKey || "", profileLabel: record.profileLabel || "", model: record.model || "", inputTokens: 0, outputTokens: 0, timestamp: new Date(`${dayKey(record.timestamp)}T00:00:00.000Z`).getTime() };
        aggregate.inputTokens += Number(record.inputTokens) || 0;
        aggregate.outputTokens += Number(record.outputTokens) || 0;
        aggregateByKey.set(key, aggregate);
    });

    return { records: currentRecords, dailyAggregates: [...aggregateByKey.values()].sort((a, b) => b.timestamp - a.timestamp) };
}

export function calculateCost(record, pricing) {
    const input = Number(record.inputTokens) || 0;
    const output = Number(record.outputTokens) || 0;
    const multiplier = pricing?.mode === "perToken" ? 1 : 1_000_000;
    return (input * (Number(pricing?.inputRate) || 0) + output * (Number(pricing?.outputRate) || 0)) / multiplier;
}

export function pricingForProfile(pricingByProfile = {}, profileKey) {
    return pricingByProfile[profileKey] || { mode: "perPrice", currency: "USD", inputRate: 0, outputRate: 0 };
}

export function profileFromRequest(body = {}, profileName = "") {
    const model = String(body.model_custom || body.model || "неизвестная модель");
    if (profileName) return { profileKey: `profile:${profileName}`, profileLabel: profileName, model };
    const source = String(body.chat_completion_source || "unknown");
    return { profileKey: `model:${source}:${model}`, profileLabel: `${source} / ${model}`, model };
}
