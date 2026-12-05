import { ConnectionProfileApi } from "../../core/connectionProfileApi.js";

export const ChronicleApiService = {
    listProfiles() {
        return ConnectionProfileApi.listProfiles();
    },

    getProfile(profileName) {
        return ConnectionProfileApi.getProfile(profileName);
    },

    // ВОТ ЗДЕСЬ ДОБАВЛЕН language = "ru"
    async generate({ profileName, systemPrompt, contextMessages, temperature = 0.7, maxTokens = 800, language = "ru", signal }) {
        // Жесткая директива языка
        const isRu = language === "ru";
        const langSystem = isRu 
            ? "[CRITICAL: Respond STRICTLY in Russian language. Отвечай ТОЛЬКО на русском языке!]"
            : "[CRITICAL: Respond STRICTLY in English language. Игнорируй русский язык контекста!]";

        const messages = [
            { role: "user", content: `[INSTRUCTION]\n${systemPrompt}\n[/INSTRUCTION]` },
            ...contextMessages,
            { role: "user", content: `Выполни инструкцию на основе сообщений выше. ${langSystem} Верни только готовый текст без лишних вступлений.` }
        ];

        return ConnectionProfileApi.request({ profileName, messages, temperature, maxTokens, signal });
    },
};
