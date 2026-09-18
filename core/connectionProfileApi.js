import { getContext, extension_settings, proxies, chat_completion_sources } from "./stApi.js";

function getChatCompletionSource(apiName) {
    if (apiName === "google") return chat_completion_sources.MAKERSUITE;
    if (apiName === "claude") return chat_completion_sources.CLAUDE;
    if (apiName === "openrouter") return chat_completion_sources.OPENROUTER;
    return apiName;
}

function extractText(data) {
    if (data.choices?.[0]?.message?.content) return data.choices[0].message.content.trim();
    if (data.candidates?.[0]?.content?.parts?.[0]?.text) return data.candidates[0].content.parts[0].text.trim();
    if (data.content?.[0]?.text) return data.content[0].text.trim();
    if (typeof data.content === "string") return data.content.trim();
    throw new Error("Connection Profile returned no readable text");
}

export const ConnectionProfileApi = {
    listProfiles() {
        return extension_settings.connectionManager?.profiles || [];
    },

    getProfile(profileName) {
        if (!profileName) return null;
        return this.listProfiles().find((profile) => profile.name === profileName) || null;
    },

    async request({ profileName, messages, temperature = 0.7, maxTokens = 800, signal }) {
        const profile = this.getProfile(profileName);
        if (!profile) throw new Error(`Connection Profile "${profileName}" was not found`);
        if (!Array.isArray(messages) || messages.length === 0) throw new Error("Connection Profile request has no messages");

        const data = {
            messages,
            temperature,
            max_tokens: maxTokens,
            stream: false,
            chat_completion_source: getChatCompletionSource(profile.api),
            use_sysprompt: false,
        };
        if (profile.model?.trim()) data.model = profile.model;
        if (profile.model_custom?.trim()) data.model_custom = profile.model_custom;

        const proxy = proxies.find((item) => item.name === profile.proxy);
        if (proxy?.url) {
            data.reverse_proxy = proxy.url;
            data.proxy_password = proxy.password || "";
        }
        if (profile.api === "custom" && profile["api-url"]) {
            data.custom_url = profile["api-url"];
            data.reverse_proxy = profile["api-url"];
        }

        const response = await fetch("/api/backends/chat-completions/generate", {
            method: "POST",
            headers: getContext().getRequestHeaders(),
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
};
