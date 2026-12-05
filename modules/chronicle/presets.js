import { getSettings, saveSettings } from "../../core/settingsStore.js";

export function listPresets() {
    return getSettings().chronicle.presets;
}

export function getPreset(id) {
    return listPresets().find((p) => p.id === id) || null;
}

export function listFolders(category = null) {
    const folders = getSettings().chronicle.presetFolders || [];
    return category ? folders.filter((folder) => folder.category === category) : folders;
}

export function getFolder(id) {
    return listFolders().find((folder) => folder.id === id) || null;
}

export function savePreset({ id, name, prompt, category, folderId, save }) {
    const settings = getSettings().chronicle;
    const presets = settings.presets;
    const existing = id ? presets.find((p) => p.id === id) : null;
    const validFolderId = folderId && settings.presetFolders?.some((folder) => folder.id === folderId && folder.category === category)
        ? folderId
        : null;

    if (existing) {
        existing.name = name;
        existing.prompt = prompt;
        existing.category = category;
        existing.folderId = validFolderId;
        existing.save = save;
    } else {
        presets.push({ id: `p_${Date.now()}`, name, prompt, category, folderId: validFolderId, save, builtin: false });
    }
    saveSettings();
}

export function saveFolder({ id, name, category }) {
    const settings = getSettings().chronicle;
    const normalizedName = name.trim();
    if (!normalizedName || !["arcs", "chapters"].includes(category)) return null;

    const existing = id ? settings.presetFolders.find((folder) => folder.id === id && !folder.builtin) : null;
    if (existing) {
        existing.name = normalizedName;
        existing.category = category;
        settings.presets.forEach((preset) => {
            if (preset.folderId === existing.id) preset.category = category;
        });
        saveSettings();
        return existing.id;
    }

    const folderId = `f_${Date.now()}`;
    settings.presetFolders.push({ id: folderId, name: normalizedName, category, builtin: false });
    saveSettings();
    return folderId;
}

// Compatibility aliases for integrations that adopted the first folder API.
export const listPresetFolders = listFolders;
export const savePresetFolder = saveFolder;
export const deletePresetFolder = deleteFolder;

export function deleteFolder(id) {
    const settings = getSettings().chronicle;
    const folder = settings.presetFolders.find((item) => item.id === id);
    if (!folder || folder.builtin) return;
    settings.presetFolders = settings.presetFolders.filter((item) => item.id !== id);
    settings.presets.forEach((preset) => {
        if (preset.folderId === id) preset.folderId = null;
    });
    saveSettings();
}

export function deletePreset(id) {
    const settings = getSettings().chronicle;
    const preset = settings.presets.find((p) => p.id === id);
    if (!preset || preset.builtin) return;
    settings.presets = settings.presets.filter((p) => p.id !== id);
    saveSettings();
}
