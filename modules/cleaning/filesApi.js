import { getContext } from "../../core/stApi.js";

/*
 * SillyTavern API contracts verified against the local ST source:
 * - POST /api/data-maid/report, body {}, returns { report, token }. This
 *   module uses only chatBackups and settingsBackups; records are {name, hash,
 *   parent?, size?, mtime?}.
 * - GET /api/data-maid/view?token=<token>&hash=<hash> returns the selected
 *   file bytes. It is used only to create a client-side ZIP before deletion.
 * - POST /api/data-maid/delete, body {token, hashes}, returns 204. Missing
 *   files are ignored by ST, so callers preflight them through /view.
 * - There is no standalone settings-backup list/delete endpoint in this ST
 *   version. Settings backups are therefore exposed exclusively via Data Maid.
 */

async function request(path, body) {
    const response = await fetch(path, {
        method: "POST",
        headers: getContext()?.getRequestHeaders?.() || { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return response.status === 204 ? null : response.json();
}

export async function getDataMaidReport() {
    const response = await request("/api/data-maid/report", {});
    if (!response?.token || !Array.isArray(response.report?.chatBackups) || !Array.isArray(response.report?.settingsBackups)) {
        throw new Error("Data Maid не вернул полный отчёт о бэкапах.");
    }
    return response;
}

export async function deleteDataMaidFiles(token, hashes) {
    return request("/api/data-maid/delete", { token, hashes });
}

export async function getDataMaidFile(token, hash) {
    const response = await fetch(`/api/data-maid/view?token=${encodeURIComponent(token)}&hash=${encodeURIComponent(hash)}`, {
        headers: getContext()?.getRequestHeaders?.(),
        cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return response.blob();
}
