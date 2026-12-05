import { getRequestHeaders } from "../../core/stApi.js";

function unwrapList(data, keys) {
    if (Array.isArray(data)) return data;
    for (const key of keys) if (Array.isArray(data?.[key])) return data[key];
    return [];
}

async function request(url, body) {
    const response = await fetch(url, {
        method: "POST",
        headers: getRequestHeaders(),
        body: JSON.stringify(body ?? {}),
    });
    if (!response.ok) throw new Error(`${url}: ${response.status} ${response.statusText}`);
    return response.json();
}

const IMAGES_BASE_PATH = "user/images";

function buildImageUrl(rawPath, folder) {
    if (!rawPath) return rawPath;
    if (/^([a-z]+:)?\/\//i.test(rawPath)) return rawPath; // уже абсолютный/внешний URL — не трогаем

    const normalized = String(rawPath).replace(/\\/g, "/").replace(/^\/+/, "");
    if (normalized.startsWith(`${IMAGES_BASE_PATH}/`)) return `/${normalized}`;
    // /api/images/list отдаёт голое имя файла без папки (см. DOM) — папку
    // (folder, уже известный нам параметр запроса) подставляем сами. Если
    // API когда-нибудь начнёт отдавать путь с папкой внутри (normalized
    // уже содержит "/") — не задваиваем её.
    const segments = normalized.includes("/")
        ? normalized.split("/")
        : [folder, normalized].filter(Boolean);

    return `/${[...IMAGES_BASE_PATH.split("/"), ...segments].map(encodeURIComponent).join("/")}`;
}

export async function listImageFolders() {
    return unwrapList(await request("/api/images/folders"), ["folders"]);
}

export async function listImages(folder) {
    const data = await request("/api/images/list", { folder });
    return unwrapList(data, ["images", "files"]).map((item) => typeof item === "string" ? { path: item } : item).map((item) => {
        const rawPath = item.path ?? item.url ?? item.file ?? item.name;
        return {
            ...item,
            path: buildImageUrl(rawPath, folder),
            name: item.name ?? String(rawPath ?? "").replace(/\\/g, "/").split("/").pop(),
        };
    }).filter((item) => item.path && item.name);
}

export async function getImageSize(path) {
    try {
        const response = await fetch(path, { method: "HEAD" });
        const length = Number(response.headers.get("content-length"));
        return Number.isFinite(length) ? length : 0;
    } catch {
        return 0;
    }
}

export async function deleteImage(path) {
    const response = await fetch("/api/images/delete", {
        method: "POST", headers: getRequestHeaders(),
        body: JSON.stringify({ path: decodeURIComponent(path.replace(/^\//, "")) }),
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
}
