// Единственное место в проекте, где мы завязаны на глубину вложенности
// файла относительно корня SillyTavern. Все остальные файлы импортируют
// то, что им нужно, отсюда через простой относительный путь внутри
// расширения (../../core/stApi.js и т.п.) — так при переносе/переименовании
// модулей ничего не ломается.

export {
    extension_settings,
    getContext,
} from "../../../../extensions.js";

export {
    chat,
    saveSettingsDebounced,
    eventSource,
    event_types,
    getPastCharacterChats,
    isGenerating,
    getRequestHeaders,
} from "../../../../../script.js";

// Optional on older SillyTavern versions; a missing export must not prevent loading Inkwell.
import * as script from "../../../../../script.js";
export const showMoreChatMessages = (...args) => script.showMoreMessages?.(...args);

export { SlashCommandParser } from "../../../../slash-commands/SlashCommandParser.js";

// Те же классы chat_completion_source и список прокси, что использует
// сама Таверна для отправки запросов к разным API — нужны, чтобы
// собрать запрос под конкретный Connection Profile вручную.
export {
    proxies,
    chat_completion_sources,
    promptManager,
} from "../../../../openai.js";
