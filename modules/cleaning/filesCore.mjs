export const DEFAULT_PROTECTED_CHAT_BACKUPS = 2;
const DAY_MS = 86_400_000;

export function createSections(report = {}, type = "both") {
    return [
        { id: "chatBackups", title: "Бэкапы чатов", files: report.chatBackups || [], protectNewestCount: DEFAULT_PROTECTED_CHAT_BACKUPS },
        { id: "settingsBackups", title: "Бэкапы настроек", files: report.settingsBackups || [], protectNewest: true },
    ].filter((section) => type === "both" || section.id === type);
}

export function backupDate(file) {
    // Data Maid returns filesystem mtime in milliseconds, not seconds or a date in the name.
    return typeof file.mtime === "number" && Number.isFinite(file.mtime)
        && file.mtime > 0 && file.mtime <= 8.64e15 ? file.mtime : null;
}

function protectedNewestFiles(section) {
    const count = section.protectNewestCount || (section.protectNewest ? 1 : 0);
    return new Set(section.files.filter((file) => backupDate(file) !== null)
        .sort((a, b) => backupDate(b) - backupDate(a) || a.name.localeCompare(b.name))
        .slice(0, count)
        .map((file) => file.hash));
}

export function protectionReason(file, section, protectedFiles, protectedFolderPattern, newest = protectedNewestFiles(section)) {
    if (protectedFiles?.[file.hash]) return "защищено вручную";
    if (file.parent && protectedFolderPattern && new RegExp(protectedFolderPattern, "i").test(file.parent)) return "защищено: служебная папка";
    if (section.protectNewestCount && newest.has(file.hash)) return `защищено: один из ${section.protectNewestCount} последних бэкапов`;
    if (section.protectNewest && newest.has(file.hash)) return "защищено: самый новый бэкап";
    return null;
}

export function buildBackupPlan(report, { days, type }, { protectedFiles, protectedFolderPattern, excluded = new Set(), now = Date.now() } = {}) {
    if (!Number.isSafeInteger(days) || days < 1 || days > 36500 || !["both", "chatBackups", "settingsBackups"].includes(type)) {
        throw new Error("Укажите целое число дней от 1 до 36500 и тип бэкапов.");
    }
    const rows = createSections(report, type).flatMap((section) => {
        const newest = protectedNewestFiles(section);
        return section.files.map((file) => {
            const date = backupDate(file);
            const protection = protectionReason(file, section, protectedFiles, protectedFolderPattern, newest);
            let reason = protection;
            if (!reason && !file.hash) reason = "нет идентификатора в отчёте";
            if (!reason && date === null) reason = "дата неизвестна";
            if (!reason && date >= now - days * DAY_MS) reason = "не старше заданного срока";
            const eligible = !reason;
            const candidate = eligible && !excluded.has(file.hash);
            return { file, date, sectionId: section.id, type: section.title, eligible, candidate,
                reason: reason || (candidate ? `старше ${days} дн.` : "исключён вручную") };
        });
    }).sort((a, b) => Number(b.candidate) - Number(a.candidate) || (b.date ?? 0) - (a.date ?? 0));
    const candidates = rows.filter((row) => row.candidate);
    return { rows, candidates, keepCount: rows.length - candidates.length,
        bytes: candidates.reduce((total, { file }) => total + (Number.isFinite(file.size) && file.size >= 0 ? file.size : 0), 0),
        unknownSizes: candidates.filter(({ file }) => !Number.isFinite(file.size) || file.size < 0).length };
}

export function candidateSignature(plan) {
    return JSON.stringify(plan.candidates.map(({ file, sectionId }) =>
        JSON.stringify([sectionId, file.hash, file.name, file.parent, file.mtime, file.size])).sort());
}

export function reportSignature(report, type) {
    return candidateSignature({ candidates: createSections(report, type).flatMap(({ id, files }) =>
        files.map((file) => ({ file, sectionId: id }))) });
}

export async function applyBackupDeletion(candidates, { fileExists, removeFile, isActive = () => true }) {
    const result = { removed: [], missing: [], remaining: [] };
    for (const { file } of candidates) {
        try {
            if (!isActive()) throw new Error("операция остановлена");
            if (!await fileExists(file.hash)) { result.missing.push(file); continue; }
            if (!isActive()) throw new Error("операция остановлена");
            await removeFile(file.hash);
            if (await fileExists(file.hash)) throw new Error("файл всё ещё доступен");
            result.removed.push(file);
        } catch (error) {
            result.remaining.push({ file, reason: error.message });
        }
    }
    return result;
}

export function formatBytes(bytes) {
    const value = Number(bytes) || 0;
    if (value < 1024) return `${value} Б`;
    if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} КБ`;
    return `${(value / 1024 / 1024).toFixed(1)} МБ`;
}
