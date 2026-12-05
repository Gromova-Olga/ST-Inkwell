import { extension_settings } from "../../core/stApi.js";
import { saveSettings } from "../../core/settingsStore.js";
import {
    evaluateImageDeletion,
    getProtectionStatusForFavorites,
    guardBulkImageDeletion as guardBulkImageDeletionCore,
} from "./protectionCore.mjs";

const GALLERY_SETTINGS_KEY = "stInkwellGallery";

function getFavorites() {
    const gallerySettings = extension_settings[GALLERY_SETTINGS_KEY] = extension_settings[GALLERY_SETTINGS_KEY] || {};
    if (!Array.isArray(gallerySettings.favorites)) gallerySettings.favorites = [];
    return gallerySettings.favorites;
}

function getFavoriteSet() {
    return new Set(getFavorites());
}

export function isFavorite(imageFileName) {
    return typeof imageFileName === "string" && getFavoriteSet().has(imageFileName);
}

/** Returns the new favorite state and persists it through SillyTavern settings. */
export function toggleFavorite(imageFileName) {
    if (typeof imageFileName !== "string" || !imageFileName) throw new TypeError("imageFileName must be a non-empty string.");

    const favorites = getFavoriteSet();
    const isNowFavorite = !favorites.has(imageFileName);
    if (isNowFavorite) favorites.add(imageFileName);
    else favorites.delete(imageFileName);

    extension_settings[GALLERY_SETTINGS_KEY].favorites = [...favorites];
    saveSettings();
    return isNowFavorite;
}

export function getProtectionStatus(imageFileName, usedInChatIndex) {
    return getProtectionStatusForFavorites(imageFileName, getFavoriteSet(), usedInChatIndex);
}

/**
 * Evaluates a single deletion. This function never deletes a file. If
 * `removeFavorite` is supplied and deletion is allowed, the favorite flag is
 * removed as the explicit action requested by the caller.
 */
export function guardImageDeletion(imageFileName, usedInChatIndex, options = {}) {
    const decision = evaluateImageDeletion(imageFileName, getFavoriteSet(), usedInChatIndex, options);
    if (decision.allowed && decision.status.reasons.includes("favorite") && options.removeFavorite) {
        toggleFavorite(imageFileName);
    }
    return decision;
}

export function guardBulkImageDeletion(imageFileNames, usedInChatIndex) {
    return guardBulkImageDeletionCore(imageFileNames, getFavoriteSet(), usedInChatIndex);
}
