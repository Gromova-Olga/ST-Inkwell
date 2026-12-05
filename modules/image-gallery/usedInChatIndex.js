import { getContext, getRequestHeaders } from "../../core/stApi.js";
import { getSettings, saveSettings } from "../../core/settingsStore.js";
import { indexMessage } from "./usedInChatIndexCore.mjs";

const CACHE_VERSION = 2;
export const normalizeChatId = (name) => String(name ?? "").replace(/\.jsonl$/i, "");

export function galleryScope(context = getContext()) {
    if (context?.groupId) return { groupId: context.groupId, key: `group:${context.groupId}` };
    const character = context?.characters?.[context.characterId];
    return character?.avatar ? { avatar: character.avatar, key: `character:${character.avatar}` } : null;
}

async function request(path, body, signal) {
    const response = await fetch(path, { method: "POST", headers: getRequestHeaders(), body: JSON.stringify(body), signal });
    if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
    return response.json();
}

const defaultAdapter = {
    async listChats(scope, signal) {
        if (scope.groupId) {
            const group = getContext()?.groups?.find((item) => String(item.id) === String(scope.groupId));
            if (!Array.isArray(group?.chats)) throw new Error("Список чатов группы недоступен.");
            return group.chats.map((id) => ({ id }));
        }
        // Unlike getPastCharacterChats, this distinguishes request failures from an empty history.
        const data = await request("/api/characters/chats", { avatar_url: scope.avatar }, signal);
        if (!data || typeof data !== "object" || data.error) throw new Error("Список чатов недоступен.");
        return Object.values(data);
    },

    async readChat(scope, id, signal) {
        const context = getContext();
        if (galleryScope(context)?.key === scope.key && normalizeChatId(context.getCurrentChatId?.() ?? context.chatId) === id && Array.isArray(context.chat)) {
            return context.chat;
        }
        const data = scope.groupId ? await request("/api/chats/group/get", { id }, signal)
            : await request("/api/chats/get", { avatar_url: scope.avatar, file_name: id }, signal);
        if (!Array.isArray(data) || (!scope.groupId && !data.length)) throw new Error(`Не удалось прочитать чат «${id}».`);
        const hasHeader = !scope.groupId || Object.hasOwn(data[0] ?? {}, "chat_metadata");
        return hasHeader ? data.slice(1) : data;
    },
};

/** Cache the archive by chat signature; the current chat is always read live. */
export async function getUsedInChatIndex(scope, { forceRebuild = false, signal, adapter = defaultAdapter } = {}) {
    signal?.throwIfAborted();
    const context = getContext();
    const currentId = normalizeChatId(context?.getCurrentChatId?.() ?? context?.chatId);
    const listed = await adapter.listChats(scope, signal);
    const chats = new Map(listed.map((chat) => [normalizeChatId(chat.file_name ?? chat.file_id ?? chat.id ?? chat.name), chat]).filter(([id]) => id));
    if (currentId && !chats.has(currentId)) chats.set(currentId, { id: currentId });
    const settings = getSettings().imageGallery;
    const cache = settings.usedInChatIndexes?.[scope.key];
    const archive = new Map();
    const index = new Map();
    for (const [id, chat] of chats) {
        signal?.throwIfAborted();
        const signature = JSON.stringify(chat);
        const cached = !forceRebuild && !scope.groupId && id !== currentId && cache?.version === CACHE_VERSION && cache.chats && Object.hasOwn(cache.chats, id)
            ? cache.chats[id] : null;
        let entries = cached?.signature === signature ? cached.entries : null;
        if (!entries) {
            const messages = await adapter.readChat(scope, id, signal);
            const perChat = new Map();
            for (let i = 0; i < messages.length; i++) {
                signal?.throwIfAborted();
                indexMessage(perChat, id, messages[i], i);
                if (i > 0 && i % 250 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
            }
            entries = [...perChat];
        }
        if (!scope.groupId && id !== currentId) archive.set(id, { signature, entries });
        for (const [name, refs] of entries) {
            if (!index.has(name)) index.set(name, []);
            for (const ref of refs) index.get(name).push(ref);
        }
    }
    signal?.throwIfAborted();
    if (!scope.groupId && adapter === defaultAdapter) {
        settings.usedInChatIndexes ??= {};
        // Version 1 consisted of bare basenames and cannot be reused for path matching.
        for (const key of Object.keys(settings.usedInChatIndexes)) {
            if (settings.usedInChatIndexes[key]?.version === 1) delete settings.usedInChatIndexes[key];
        }
        settings.usedInChatIndexes[scope.key] = { version: CACHE_VERSION, chats: Object.fromEntries(archive) };
        saveSettings();
    }
    return { chats: [...chats.keys()], currentId, index };
}
