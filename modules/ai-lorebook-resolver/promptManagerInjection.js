export const PROMPT_MANAGER_ITEM_ID = "st-inkwell-ai-lorebook";
const WORLD_INFO_BEFORE_ID = "worldInfoBefore";

function hasPromptManagerApi(promptManager) {
    return Boolean(
        promptManager
        && typeof promptManager.addPrompt === "function"
        && typeof promptManager.getPromptById === "function"
        && typeof promptManager.getPromptOrderForCharacter === "function"
        && promptManager.activeCharacter,
    );
}

export function createPromptManagerInjection(getPromptManager) {
    function getActiveOrder() {
        const promptManager = getPromptManager();
        if (!hasPromptManagerApi(promptManager)) return null;
        const order = promptManager.getPromptOrderForCharacter(promptManager.activeCharacter);
        return Array.isArray(order) ? { promptManager, order } : null;
    }

    function clearItem(promptManager) {
        const item = promptManager?.getPromptById?.(PROMPT_MANAGER_ITEM_ID);
        if (item) item.content = "";
    }

    return {
        setContent(content) {
            const active = getActiveOrder();
            if (!active) return false;

            const { promptManager, order } = active;
            const worldInfoIndex = order.findIndex((item) => item?.identifier === WORLD_INFO_BEFORE_ID);
            if (worldInfoIndex === -1) {
                clearItem(promptManager);
                return false;
            }

            let prompt = promptManager.getPromptById(PROMPT_MANAGER_ITEM_ID);
            if (!prompt) {
                promptManager.addPrompt({
                    name: "ST-Inkwell AI Lorebook",
                    content: "",
                    role: "system",
                    // Non-system prompts are included by ST's ordinary relative prompt path.
                    system_prompt: false,
                    marker: false,
                    extension: false,
                }, PROMPT_MANAGER_ITEM_ID);
                prompt = promptManager.getPromptById(PROMPT_MANAGER_ITEM_ID);
            }
            if (!prompt) return false;

            // Keep a previously registered item compatible with ST's ordinary prompt path.
            prompt.system_prompt = false;
            prompt.marker = false;
            prompt.role = "system";

            // Keep exactly one item without disturbing the order of any other prompt.
            for (let index = order.length - 1; index >= 0; index--) {
                if (order[index]?.identifier === PROMPT_MANAGER_ITEM_ID) order.splice(index, 1);
            }
            const updatedWorldInfoIndex = order.findIndex((item) => item?.identifier === WORLD_INFO_BEFORE_ID);
            order.splice(updatedWorldInfoIndex + 1, 0, { identifier: PROMPT_MANAGER_ITEM_ID, enabled: true });
            prompt.content = String(content);
            return true;
        },
        clear() {
            const active = getActiveOrder();
            if (!active) return false;
            clearItem(active.promptManager);
            return true;
        },
    };
}
