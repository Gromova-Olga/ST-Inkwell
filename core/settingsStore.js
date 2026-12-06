import { extension_settings, saveSettingsDebounced } from "./stApi.js";

export const EXTENSION_NAME = "ST-Inkwell";

const DEFAULTS = {
    ui: {
        language: "ru",
        sidebarCollapsed: false,
        theme: "light",
    },
    enabledModules: {},
    lorebookFolders: {
        folders: [],
        assignments: {},
        chatBindings: {},
        isCompact: false,
    },
    chatExporter: {
        includePlainText: true,
        includeNames: true,
        includeTimestamp: false,
        includeNumbers: false,
    },
    imageGallery: {
        usedInChatIndexes: {},
    },
    cleaning: {
        protectedFiles: {},
        protectedFolderPattern: "(^|[_-])(ref|refs|reference|references)([_-]|$)",
    },
    autoStyle: {
        chatBindings: {},
        resetUnbound: false,
    },
    chatOrganizer: {
        enabled: true,
        borderColor: "#444444",
        folderBg: "#111111",
        bgOpacity: 5,
        accentColor: "#222222",
        noteColor: "#f0c060",
        notes: {},
        chatNames: {},
        pinned: {},
        tags: {},
        customOrder: {},
        folderColors: {},
        folderSort: {},
        chatImages: {},
        folderImages: {},
        folderSettings: {},
        folderBgImages: {},
        folderOpacity: {},
        chatBorderRadius: 8,
        chatBorderWidth: 0,
        chatBorderColor: "#444444",
        chatBorderStyle: "solid",
        mobileMode: "mobile",
    },
    omniBlock: {
        hideNativeMessageActions: false,
        triggerMode: "compact",
    },
    hiddenHub: {
        cubeX: 100,
        cubeY: 100,
        hiddenButtons: [],
        hiddenFloating: [],
        topbarIdsMigrated: false,
        cubeSize: 52,
        cubeIcon: "🎲",
        cubeColor: "#b478ff",
        cubeBackground: "#1e1428",
    },
    tokenTracker: {
        records: [],
        dailyAggregates: [],
        pricingByProfile: {},
    },
    advancedNotes: {
        tree: [],
        activeFileId: null,
        window: { top: 80, left: 200, width: 700, height: 500 },
        fab: { top: 400, left: 0 },
        sidebarWidth: 200,
        windowOpacity: 100,
    },
    aiLorebookResolver: {
        enabled: false,
        resolverProfile: "",
        indexerProfile: "",
        mode: "fullEntries",
        contextMessages: 30,
        maxSelectedEntries: 12,
        timeoutMs: 15000,
        resolverTemperature: 0,
        resolverMaxTokens: 600,
        customResolverInstructions: "",
        customStoryEngineInstructions: "",
        indexerTimeoutMs: 30000,
        indexerTemperature: 0.2,
        indexerMaxTokens: 1800,
        storyEngine: {
            enabled: false,
            maxPlotPushEntries: 2,
            gapMessages: 5,
        },
        placement: {
            position: 0,
            depth: 0,
            role: 0,
        },
        loreTrees: {},
        // Empty means choose the most useful presentation for the current screen.
        treeVisualizerViewMode: "",
    },
    chronicle: {
        lastProfile: "",
        lastPresetId: "arc",
        temperature: 0.7,
        maxTokens: 800,
        autoByChat: {},
        presetFolders: [
            { id: "core_chronicle", name: "1. Сюжет и хронология", category: "arcs", builtin: true },
            { id: "psychology_relations", name: "2. Психология и отношения", category: "arcs", builtin: true },
            { id: "survival_mystery", name: "3. Выживание и расследования", category: "arcs", builtin: true },
            { id: "chapters_archive", name: "4. Анализ глав (Летопись)", category: "chapters", builtin: true },
        ],
        presets: [
            {
                id: "entry_base",
                name: "1.1. Main entry (Сюжет, факты, химия)",
                category: "arcs",
                folderId: "core_chronicle",
                builtin: true,
                prompt: `[SYSTEM INSTRUCTION: MEMORY BOOK PROTOCOL]
I want you to keep a structured event log (Memory Book) after the completion of each story Arc or important scene. Your task is to record not only the plot but also the world logic, the state of the characters, and the development of their relationships.
When I ask you to summarize or conclude an Arc, use the following template strictly in this format:
***
### Memory Book Entry: Arc [Number] (HEADING: ESSENCE OF THE EVENT)
**1. Arc/Event Title:**
Provide a short, concise title reflecting the main theme.
**2. Brief Narrative (The Vibe):**
A concise retelling of the arc's plot (3-5 sentences).
* Describe the setup, climax, and resolution.
* Convey the atmosphere (tension, coziness, horror, action).
* Highlight key turning points (plot twists).

**3. Key Facts (Hard Logic):**
A list of specific, undeniable changes in the world and the characters' states. Use bullet points.
* **Character Status:** Injuries, illnesses, new abilities, physical changes.
* **Inventory/Resources:** What was found, lost, or created (weapons, key items, base).
* **NPCs/Enemies:** Who died, who became an ally, who revealed themselves as an enemy.
* **Location:** Where the characters are currently located, changes in the environment.

**4. Relationship Dynamics (Chemistry):**
A psychological analysis of the connections between the characters.
* How has their attitude toward each other changed?
* Were there any conflicts, reconciliations, or growing closeness?
* Key quotes or thoughts that define their connection at this moment.`,
            },
            {
                id: "entry_narrative_4step",
                name: "1.2. Main entry (4-Step Narrative: Фабула без вайба)",
                builtin: true,
                folderId: "core_chronicle",
                category: "arcs",
                prompt: `[SYSTEM INSTRUCTION: MEMORY BOOK PROTOCOL]
After completing a story arc or important scene, keep a structured event log (Memory Book). When I ask you to summarize an arc, use the following template strictly:

***
### HEADING: ESSENCE OF THE EVENT

**Narrative:**

Give a plain, factual retelling of what happened, broken into four parts. Each part: 2-4 sentences, no flowery language, no metaphors, no atmosphere-building — just state what happened, who did what, what was said or decided.

* **Setup** — how the arc began, where the characters were, what triggered the events.
* **Development** — what happened next, what actions or decisions were made.
* **Turning Point** — the key twist or moment that changed the situation.
* **Resolution** — how it ended, what state the characters are in now.
***`,
            },
            {
                id: "entry_rel",
                name: "2.1. Relationship Current (Поведенческая реальность)",
                category: "arcs",
                folderId: "psychology_relations",
                builtin: true,
                prompt: `4.1 [RELATIONSHIP CURRENT — Arc X]
This overwrites all previous relationship states.
This is behavioral reality, not history.

== [Character A] <-> [Character B] ==
DEFAULT MODE:
[How they coexist in a normal, everyday scene — 2-3 sentences.
Specific actions, not emotional analysis.]

[CHARACTER A]'S ACTIVE PATTERNS:
- [specific behavior they are currently demonstrating]
- [specific behavior]

[CHARACTER B]'S ACTIVE PATTERNS:
- [specific behavior]
- [specific behavior]

WHAT NO LONGER HAPPENS:
- [Character A] does not [outdated pattern from earlier arcs]
- [Character B] does not [outdated pattern]

TENSION/UNRESOLVED:
[What is still unresolved or hanging in the air between them — 1-2 sentences.
If nothing — skip this.]

== [Character A]/[Character B] <-> [NPC, if any are active] ==
* [NPC Name]: [1-2 sentences of their current status]`,
            },
            {
                id: "entry_psych",
                name: "2.2. Psychological Legacy (Травмы, триггеры, регуляция)",
                category: "arcs",
                folderId: "psychology_relations",
                builtin: true,
                prompt: `4.2 [PSYCHOLOGICAL LEGACY — Arc X]
This is not a healing arc tracker. Trauma does not resolve linearly 
and does not resolve on schedule. Do not soften or resolve any item 
below unless it is explicitly moved to RESOLVED.

[INSTRUCTION: REPEAT THE FOLLOWING WOUND BLOCK FOR BOTH [CHARACTER A] AND [CHARACTER B]]

== [Character Name] — Active Wounds ==

WOUND: [brief name, e.g., "Forced restraint / captivity"]
ORIGIN: [1 sentence — what happened]
CURRENT SEVERITY: [Raw / Managed / Dormant — not "Healing", this is not a progress scale]
TRIGGERS (do not neutralize without explicit permission):
- [specific physical/situational trigger, e.g., "hands pinning wrists above head"]
- [trigger]
REACTION PATTERN: [what happens physically/behaviorally — freeze, dissociation, 
  fight response, specific phrase or shutdown]
WHAT HELPS (does not cure, only regulates):
- [specific action by a partner that reduces intensity]
WHAT DOES NOT HELP / MAKES IT WORSE:
- [pattern to avoid]

DO NOT: resolve this wound through a single conversation, a single 
tender scene, or narrative convenience. Regression under stress is 
expected and realistic, not a continuity error.

== RESOLVED (moved here only by explicit author instruction) ==
[empty, until you explicitly decide that something is truly resolved]`,
            },
            {
                id: "entry_conflict",
                name: "2.3. Conflict State (Угрозы, союзники, таймеры)",
                category: "arcs",
                folderId: "psychology_relations",
                builtin: true,
                prompt: `4.3 [CONFLICT STATE — Arc X]
Overwrites previous conflict state.

== Active Threats ==
* [Name/Faction]: [what they want] / [current threat level: 
  Watching / Pressuring / Active Move] / [what they know]

== Open Questions (unresolved plot threads) ==
* [Question that keeps the plot open, e.g., "Who orchestrated the kidnapping?"]

== Standing Assets / Allies ==
* [Name]: [what they provide] / [conditions/debt, if any] / [reliability]

== Ticking Clocks ==
* [Something with a deadline, e.g., "Thea's Vitae blockage — duration unknown, 
  physiological deadline"]`,
            },
            {
                id: "entry_sex",
                name: "2.5. Sexual Dynamics & Intimacy (Секс, кинки, лимиты)",
                category: "arcs",
                folderId: "psychology_relations",
                builtin: true,
                prompt: `4.4 [SEXUAL DYNAMICS & INTIMACY — Arc X]
This overwrites previous sexual states. Sexual intimacy is an extension 
of psychological and relationship reality, not a separate mechanical 
minigame. If the relationship is strained (see 4.1), sex reflects that.

== CURRENT DYNAMIC & VIBE ==
[How they engage in sex RIGHT NOW in this arc — 2-3 sentences. 
Not a list of positions, but the emotional and physical "vibe". 
E.g., "Desperate, almost aggressive grounding", "Playful but with a heavy dominant edge", "Slow, sensory, and hyper-focused on touch."]

== INITIATION & ROLES ==
* Initiator: [Who initiates and how? E.g., "Helga via physical invasion of personal space", "Catherine via verbal provocation or prolonged eye contact."]
* Power Dynamic: [Current power balance. E.g., "Situational switch, but Helga takes lead when Catherine dissociates", "Fixed Dom/Sub, but Catherine demands verbal praise."]
* Pacing & Focus: [Sensory/emotional focus. E.g., "High friction, fast pacing, focus on raw physical sensation", "Slow, eye-contact heavy, focus on emotional connection."]

== ACTIVE KINKS & PREFERENCES ==
* In Rotation (Active now):
  - [Specific kink/fetish currently active. E.g., "Light breath play", "Overstimulation", "Praise/degradation mix"]
  - [Another item]
* Baseline (The foundation):
  - [Core preferences always present. E.g., "Deep kissing", "Sensory deprivation (blindfolds)", "Morning sex"]
* Edge / Exploring (Pushing boundaries):
  - [Things they are testing or moving toward, not yet routine. E.g., "Light impact play", "Public risk/exhibitionism"]

== HARD LIMITS & SEXUAL TRIGGERS (CRITICAL) ==
* HARD LIMITS (Absolute NOs):
  - [Strict taboos. E.g., "No non-con/dub-con", "No blood/gore", "No specific body play due to dysphoria"]
* SOFT LIMITS & SEXUAL TRIGGERS (Tied to 4.2):
  - [What causes flashbacks or shutdown *specifically in bed*. E.g., "Hands pinning wrists above head triggers captivity wound (4.2)", "Sudden loud noises break arousal instantly"]
* AFTERCARE & REGULATION:
  - [What is required IMMEDIATELY AFTER to return to baseline. E.g., "Catherine requires physical weight/pressure and silence", "Helga needs verbal reassurance and physical distance to decompress"]

== SEXUAL TENSION / UNRESOLVED ==
[What is sexually unresolved or hanging in the air — 1-2 sentences. 
E.g., "Catherine is holding back her dominant tendencies out of fear of triggering Helga", "Helga wants to try X but is too embarrassed to ask."]`,
            },
            {
                id: "entry_epistemic",
                name: "2.4. Epistemic Matrix (Кто что знает)",
                category: "arcs",
                folderId: "psychology_relations",
                builtin: true,
                prompt: `[EPISTEMIC MATRIX & MUTUAL KNOWLEDGE — Arc X]
This tracks mutual knowledge, observed behavioral traits, personal history, and epistemic boundaries between characters.
CRITICAL MANDATE: Characters are NOT omniscient. Only list facts, quirks, and history that have ACTUALLY been revealed, explicitly confessed, or tangibly observed in the text. Do not assume character A knows character B's backstory unless it was witnessed or spoken aloud.

[INSTRUCTION: GENERATE MUTUAL PERSPECTIVES FOR [CHARACTER A] AND [CHARACTER B], AND RELEVANT NPCS IF APPLICABLE]

== WHAT [CHARACTER A] KNOWS ABOUT [CHARACTER B] ==
* CONFIRMED HISTORY & PAST:
  - [Specific biographical fact or trauma known]
* KNOWN HABITS, QUIRKS & PREFERENCES:
  - Likes / Comforts: [Specific preferences]
  - Dislikes / Aversions: [Specific dislikes]
  - Behavioral Tells / Quirks: [Observable physical habits]
* OBSERVED COMPETENCIES & LIMITS:
  - [Skills or limits A has actually seen B exhibit]
* MISCONCEPTIONS & ASSUMPTIONS:
  - [False assumptions A believes to be true]
* DELIBERATE SECRETS HELD FROM [CHARACTER B]:
  - [What A is actively concealing]

== WHAT [CHARACTER B] KNOWS ABOUT [CHARACTER A] ==
* CONFIRMED HISTORY & PAST:
  - [Specific history explicitly known to B]
* KNOWN HABITS, QUIRKS & PREFERENCES:
  - Likes / Comforts: [Specific preferences]
  - Dislikes / Aversions: [Specific dislikes]
  - Behavioral Tells / Quirks: [Habits, physical tells]
* OBSERVED COMPETENCIES & LIMITS:
  - [Skills witnessed]
* MISCONCEPTIONS & ASSUMPTIONS:
  - [Wrong conclusions B reached]
* DELIBERATE SECRETS HELD FROM [CHARACTER A]:
  - [What B is actively withholding]

== ACTIVE SHARED KNOWLEDGE / THE TABOO VOID ==
* MUTUAL SILENT TRUTHS:
  - [Things both know, know that the other knows, but refuse to vocalize]
* THE INFORMATION GAP:
  - [The biggest unresolved question they have about each other]`,
            },
            {
                id: "entry_stronghold",
                name: "3.1. Stronghold & Survival (База, ресы, логистика)",
                category: "arcs",
                folderId: "survival_mystery",
                builtin: true,
                prompt: `[STRONGHOLD, LOGISTICS & SURVIVAL REALITY — Arc X]
This tracks material scarcity, structural wear, item persistence, and environmental vulnerability. Overwrites previous shelter and inventory states.
MANDATE: Enforce hard physics and object permanence. Resources run out; weapons jam; fortifications rot without maintenance; wounds need bandages; comfort is earned through labor.

== PRIMARY BASE / SHELTER STATE ==
* LOCATION & ESSENCE: [Current shelter name, brief layout]
* DEFENSIVE MATRIX:
  - Fortifications & Security: [Locks, barricades, traps]
  - Structural Integrity: [Damaged walls, weak spots]
  - Concealment: [Smoke, noise footprint, light discipline]
* CRITICAL VULNERABILITIES:
  - [Specific operational weakness]
  - [Immediate environmental hazard]
* LIVING AMENITIES & HABITABILITY:
  - Heat / Power / Water: [Operational status, fuel reserves]
  - Medical / Hygiene: [Bedding, sterile supplies]

== LOGISTICS & RESOURCE RESERVES (Hard counts / Burn rates) ==
* FOOD & CLEAN WATER: [Estimated days remaining; quality]
* MEDICINE & CHEMICALS: [Bandages, antibiotics, vital drugs]
* AMMUNITION & ARSENAL: [Caliber/count, mechanical condition]
* POWER & FUEL: [Batteries, kerosene, firewood]
* CRITICAL SHORTAGES:
  - [Vital item 1]
  - [Vital item 2]

== EQUIPPED INVENTORY & RECENT CARGO ==
[Repeat per active character]
* [CHARACTER NAME]:
  - Worn / On Body: [Clothes, armor, holsters]
  - Pack / Stash: [Tools, scrap, rations]
  - Broken / Spent / Lost This Arc: [Items permanently destroyed or dropped]

== TRANSPORT & VEHICLES (If applicable, else write "N/A") ==
* Vehicle Status: [Fuel, tire wear, armor, cargo]

== LOGISTICAL CLOCK ==
* [What specific system or supply will fail if not maintained in 24-48 hours?]`,
            },
            {
                id: "auto_condensed",
                name: "1.3. Auto-Chronicle (Авто-выжимка, факты)",
                category: "arcs",
                folderId: "core_chronicle",
                builtin: true,
                prompt: `[SYSTEM INSTRUCTION: AUTO-CHRONICLE MICRO-LOG]
Analyze the recent exchange and extract the immediate factual progression.
CRITICAL RULES:
- 2-3 sentences MAXIMUM.
- Focus ONLY on: Action taken, decision made, immediate physical consequence, or major reveal.
- NO emotional analysis, NO flowery prose, NO relationship dynamics unless it was a definitive physical shift.
- Write in dry, telegraphic English.`,
            },
            {
                id: "entry_investigation",
                name: "3.2. Investigation Board (Детектив: улики, подозреваемые, теории)",
                category: "arcs",
                folderId: "survival_mystery",
                builtin: true,
                prompt: `[INVESTIGATION & MYSTERY TRACKER — Arc X]
This tracks the current state of an active investigation, including hard evidence, suspects, and working theories. Overwrites previous investigation states.
CRITICAL MANDATE: Distinguish strictly between HARD FACTS (what is proven) and WORKING THEORIES (what the characters currently guess). Do not invent clues that have not been explicitly found in the text.

== THE CORE MYSTERY ==
* ACTIVE CASE: [1-2 sentences defining the main crime or mystery currently being investigated]
* CURRENT PARADIGM: [How the characters currently view the case overall, e.g., "They believe it was a targeted hit, not a random robbery."]

== HARD EVIDENCE & CLUES (Confirmed findings) ==
* PHYSICAL & FORENSIC:
  - [Specific physical item or trace found, e.g., "9mm shell casing near the east window"]
  - [Another clue]
* TESTIMONY & DATA:
  - [Specific information verified from witnesses, recordings, or files]
* MISSING PIECES (The Holes):
  - [Crucial evidence that should be there but is mysteriously absent, e.g., "No murder weapon found", "Security footage has a 10-minute gap"]

== SUSPECTS & PERSONS OF INTEREST ==
[Repeat for each relevant NPC]
* [SUSPECT NAME]:
  - Status: [POI / Prime Suspect / Cleared / Unknown]
  - Motive: [Known or suspected reason for the crime]
  - Alibi & Means: [Verified or unverified whereabouts; do they have the capacity/skills to do it?]
  - Red Flags: [Suspicious behavior or contradictions observed by the characters]

== THE WORKING THEORY (The Murder Board) ==
* CURRENT HYPOTHESIS: [What the characters explicitly believe happened right now, step-by-step]
* CONTRADICTIONS: [What currently does not make sense or contradicts this hypothesis]

== ACTIVE LEADS & NEXT STEPS ==
* [Specific action the characters plan to take next, e.g., "Question the bartender at The Neon Lamp", "Wait for the lab results on the soil sample"]`,
            },
            {
                id: "chronicle_dry",
                name: "4.1. Chronicle Update Protocol (Сухая выжимка сюжета)",
                category: "chapters",
                folderId: "chapters_archive",
                builtin: true,
                prompt: `[SYSTEM INSTRUCTION: CHRONICLE UPDATE PROTOCOL]
ROLE: You are the lorebook archivist for a roleplay game.
TASK: Analyze the provided chapter texts (Arcs) and extract only the dry plot chronology.

RULES & CONSTRAINTS:
* Ignore emotions, "The Vibe", and deep relationship analysis.
* Record only established facts: who killed whom, what secrets were revealed, what deals were made, who moved where.
* Write as briefly as possible, in a telegraphic style. Limit to 2-3 sentences per Act.
* OUTPUT LANGUAGE: English (to save tokens and ensure optimal AI comprehension).
***`,
            },
            {
                id: "master_status",
                name: "4.2. Master Status Update (Текущий срез: психика и политика)",
                category: "chapters",
                folderId: "chapters_archive",
                builtin: true,
                prompt: `[SYSTEM INSTRUCTION: MASTER STATUS UPDATE PROTOCOL]
ROLE: You are a psychologist and analyst for a roleplay game.
TASK: Analyze the provided chapter texts and update the current "Master Statuses" of the characters.

RULES & CONSTRAINTS:
* NO HISTORY: I do not need the history of how relationships changed. Provide only the final snapshot at the exact moment the last chapter ends.
* CHARACTER PROFILE: Form a concise profile of the main character (physiology, psychology, new abilities).
* RELATIONSHIP STATUS: Describe the dynamic ([Character A] <-> [Character B], [Character A] <-> [NPC], etc.) in 1-2 concise sentences reflecting the current balance of power and level of trust.
* POLITICS: Update the active list of enemies and allies based on the latest events.
* OUTPUT LANGUAGE: English.`,
            },
        ],
    },
};

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function ensureDefaults(target, defaults) {
    for (const key of Object.keys(defaults)) {
        const def = defaults[key];
        if (target[key] === undefined || (Array.isArray(def) && !Array.isArray(target[key]))
            || (def !== null && typeof def === "object" && !Array.isArray(def)
                && (!target[key] || typeof target[key] !== "object" || Array.isArray(target[key])))) {
            target[key] = Array.isArray(def) || typeof def === "object" ? clone(def) : def;
        } else if (def !== null && typeof def === "object" && !Array.isArray(def)) {
            ensureDefaults(target[key], def);
        }
    }
    return target;
}

const CHRONICLE_PRESET_ASSIGNMENTS = {
    entry_base: { folderId: "core_chronicle", category: "arcs" },
    entry_narrative_4step: { folderId: "core_chronicle", category: "arcs" },
    auto_condensed: { folderId: "core_chronicle", category: "arcs" },
    entry_rel: { folderId: "psychology_relations", category: "arcs" },
    entry_psych: { folderId: "psychology_relations", category: "arcs" },
    entry_conflict: { folderId: "psychology_relations", category: "arcs" },
    entry_epistemic: { folderId: "psychology_relations", category: "arcs" },
    entry_sex: { folderId: "psychology_relations", category: "arcs" },
    entry_stronghold: { folderId: "survival_mystery", category: "arcs" },
    entry_investigation: { folderId: "survival_mystery", category: "arcs" },
    chronicle_dry: { folderId: "chapters_archive", category: "chapters" },
    master_status: { folderId: "chapters_archive", category: "chapters" },
};

function migrateChroniclePresetFolders(chronicle) {
    const narrativePreset = DEFAULTS.chronicle.presets.find((preset) => preset.id === "entry_narrative_4step");
    if (narrativePreset && !chronicle.presets?.some((preset) => preset.id === narrativePreset.id)) {
        const entryBaseIndex = chronicle.presets.findIndex((preset) => preset.id === "entry_base");
        chronicle.presets.splice(entryBaseIndex + 1, 0, clone(narrativePreset));
    }
    for (const preset of chronicle.presets || []) {
        const assignment = CHRONICLE_PRESET_ASSIGNMENTS[preset.id];
        if (!assignment || preset.folderId !== undefined) continue;
        preset.folderId = assignment.folderId;
        if (!preset.category) preset.category = assignment.category;
    }
}

/**
 * Возвращает объект настроек всего расширения. Все три модуля хранят
 * свою часть внутри одного extension_settings[EXTENSION_NAME], чтобы не
 * плодить три независимых ключа в настройках SillyTavern.
 */
export function getSettings() {
    const stored = extension_settings[EXTENSION_NAME];
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) extension_settings[EXTENSION_NAME] = {};
    const settings = ensureDefaults(extension_settings[EXTENSION_NAME], DEFAULTS);
    migrateChroniclePresetFolders(settings.chronicle);
    // Preserve notes created before Advanced Notes became an Inkwell module.
    if (!settings.advancedNotesMigrated && extension_settings["ST-Advanced-Notes"]) {
        settings.advancedNotes = { ...clone(DEFAULTS.advancedNotes), ...clone(extension_settings["ST-Advanced-Notes"]) };
        settings.advancedNotesMigrated = true;
    }
    // Preserve bindings made before Auto Style was incorporated into Inkwell.
    if (!settings.autoStyleMigrated && extension_settings["ST-Auto-Style"]) {
        settings.autoStyle = { ...clone(DEFAULTS.autoStyle), ...clone(extension_settings["ST-Auto-Style"]) };
        settings.autoStyleMigrated = true;
    }
    // Preserve all chat organization metadata created by the standalone extension.
    if (!settings.chatOrganizerMigrated && extension_settings["ST-Chat-Organizer"]) {
        settings.chatOrganizer = { ...clone(DEFAULTS.chatOrganizer), ...clone(extension_settings["ST-Chat-Organizer"]) };
        settings.chatOrganizerMigrated = true;
    }
    // Preserve the cube placement and captured elements from ST-Hidden-Hub.
    if (!settings.hiddenHubMigrated && extension_settings["ST-Hidden-Hub"]) {
        settings.hiddenHub = { ...clone(DEFAULTS.hiddenHub), ...clone(extension_settings["ST-Hidden-Hub"]) };
        settings.hiddenHubMigrated = true;
    }
    if (settings.aiLorebookResolver?.prompts) delete settings.aiLorebookResolver.prompts;
    return settings;
}

export function saveSettings() {
    saveSettingsDebounced();
}

// Remove the retired module's configuration (including any stored token).
export function removeLegacySyncSettings() {
    const settings = extension_settings[EXTENSION_NAME];
    if (!settings) return;
    const removed = ["gitSync", "gitSyncMigrated"].filter((key) => Object.hasOwn(settings, key));
    for (const key of removed) delete settings[key];
    if (removed.length) saveSettings();
}

export function isModuleEnabled(id) {
    return extension_settings[EXTENSION_NAME]?.enabledModules?.[id] !== false;
}

export function setModuleEnabled(id, enabled) {
    getSettings().enabledModules[id] = enabled;
    saveSettings();
}

export function getLanguage() {
    return getSettings().ui.language || "ru";
}

export function setLanguage(lang) {
    getSettings().ui.language = lang;
    saveSettings();
}
