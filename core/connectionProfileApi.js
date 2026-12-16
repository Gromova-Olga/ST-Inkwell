import { getContext, extension_settings, proxies, chat_completion_sources } from "./stApi.js";

function getChatCompletionSource(apiName) {
    if (apiName === "google") return chat_completion_sources.MAKERSUITE;
    if (apiName === "claude") return chat_completion_sources.CLAUDE;
    if (apiName === "openrouter") return chat_completion_sources.OPENROUTER;
    return apiName;
}

function extractText(data) {
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content === "string" && content.trim()) return content.trim();
    const parts = Array.isArray(content) ? content : (data?.candidates?.[0]?.content?.parts ?? data?.content);
    if (Array.isArray(parts)) {
        const text = parts.filter((part) => !part.thought && (!part.type || part.type === "text"))
            .map((part) => part.text || "").join("").trim();
        if (text) return text;
    }
    if (typeof data.content === "string") return data.content.trim();
    throw new Error("Connection Profile returned no readable text");
}

function xhrRequest(url, { method, headers, body, signal }) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open(method, url, true);
        for (const [key, value] of headers.entries()) xhr.setRequestHeader(key, value);
        const abort = () => xhr.abort();
        const cleanup = () => signal?.removeEventListener("abort", abort);
        if (signal) {
            if (signal.aborted) return reject(new DOMException("Aborted", "AbortError"));
            signal.addEventListener("abort", abort, { once: true });
        }
        xhr.onloadend = cleanup;
        xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, status: xhr.status, text: () => Promise.resolve(xhr.responseText), json: () => Promise.resolve(JSON.parse(xhr.responseText)) });
        xhr.onerror = () => reject(new Error("Network error"));
        xhr.onabort = () => reject(new DOMException("Aborted", "AbortError"));
        try { xhr.send(body); } catch (error) { cleanup(); reject(error); }
    });
}

export const ConnectionProfileApi = {
    listProfiles() {
        return extension_settings.connectionManager?.profiles || [];
    },

    getProfile(profileName) {
        if (!profileName) return null;
        return this.listProfiles().find((profile) => profile.name === profileName) || null;
    },

    async request({ profileName, messages, temperature = 0.7, maxTokens = 800, signal, source }) {
        const profile = this.getProfile(profileName);
        if (!profile) throw new Error(`Connection Profile "${profileName}" was not found`);
        if (profile.mode === "tc") throw new Error("Select a Chat Completion connection profile, not Text Completion");
        if (!Array.isArray(messages) || messages.length === 0) throw new Error("Connection Profile request has no messages");

        const data = {
            messages,
            temperature,
            max_tokens: maxTokens,
            stream: false,
            chat_completion_source: getChatCompletionSource(profile.api),
            use_sysprompt: false,
            // This is a reference to a server-side secret, not the API key itself.
            // Without it ST falls back to the currently active key for the provider.
            secret_id: profile["secret-id"],
        };
        const model = (profile.api === "custom" && profile.model_custom?.trim()) || profile.model?.trim();
        if (model) data.model = model;
        if (profile.model_custom?.trim()) data.model_custom = profile.model_custom;

        const proxy = proxies.find((item) => item.name === profile.proxy);
        if (profile.api !== "custom" && profile.api !== "openrouter" && proxy?.url) {
            data.reverse_proxy = proxy.url;
            data.proxy_password = proxy.password || "";
        }
        if (profile.api === "custom" && profile["api-url"]) {
            data.custom_url = profile["api-url"];
        }

        const headers = new Headers(getContext().getRequestHeaders());
        if (source === "resolver" || source === "indexer") headers.set("X-ST-Inkwell-Source", source);
        // HTTP header values cannot contain Cyrillic or other non-Latin-1 text.
        headers.set("X-ST-Inkwell-Profile", encodeURIComponent(profile.name));
        headers.set("X-ST-Inkwell-Profile-Encoding", "uri");

        const response = await xhrRequest("/api/backends/chat-completions/generate", {
            method: "POST",
            headers,
            body: JSON.stringify(data),
            signal,
        });
        if (!response.ok) {
            const detail = await response.text();
            throw new Error(`Connection Profile HTTP ${response.status}: ${detail.substring(0, 300)}`);
        }

        const result = await response.json();
        if (result.error) {
            const detail = typeof result.error === "string"
                ? result.error
                : (result.error.message || JSON.stringify(result.error));
            throw new Error(detail);
        }
        return extractText(result);
    },

    async testConnection({ profileName, signal, source }) {
        return this.request({
            profileName,
            messages: [{ role: "user", content: "Reply with only OK." }],
            temperature: 0,
            maxTokens: 16,
            signal,
            source,
        });
    },
};
