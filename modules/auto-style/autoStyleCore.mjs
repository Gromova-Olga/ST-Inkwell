export async function mapWithConcurrency(items, limit, callback) {
    const results = new Array(items.length);
    let nextIndex = 0;
    const worker = async () => {
        while (nextIndex < items.length) {
            const index = nextIndex++;
            results[index] = await callback(items[index], index);
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
    return results;
}

export function normalizeBackgrounds(payload) {
    const images = Array.isArray(payload?.images) ? payload.images : Array.isArray(payload) ? payload : [];
    return [...new Set(images.map((image) => typeof image === "string" ? image : image?.filename).filter(Boolean))].sort();
}
