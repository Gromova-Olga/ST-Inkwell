import { getSettings, isModuleEnabled, saveSettings } from "../../core/settingsStore.js";
import { escapeHtml } from "../../shared/utils.js";
import { deleteDataMaidFiles, getDataMaidFile, getDataMaidReport } from "./filesApi.js";
import { applyBackupDeletion, backupDate, buildBackupPlan, candidateSignature, createSections, formatBytes, reportSignature } from "./filesCore.mjs";
import { createZip } from "./zip.js";

const config = () => getSettings().cleaning;
const volume = (plan) => `~${formatBytes(plan.bytes)}${plan.unknownSizes ? ` + неизвестный объём (${plan.unknownSizes})` : ""}`;
const label = (file) => file.parent ? `${file.parent}/${file.name}` : file.name;

function backupRow({ file, type, reason, eligible, candidate, date }, index, preview) {
    const manuallyProtected = Boolean(config().protectedFiles[file.hash]);
    return `<li class="clf-card">
        <div class="clf-card-main"><strong>${escapeHtml(label(file))}</strong>
            <span>${type} · ${Number.isFinite(file.size) ? formatBytes(file.size) : "размер неизвестен"} · ${date ? new Date(date).toLocaleString() : "дата неизвестна"}</span>
            ${preview ? `<em>${candidate ? "К удалению" : "Останется"}: ${escapeHtml(reason)}</em>` : ""}
        </div>
        ${preview && eligible ? `<label><input class="clf-include" type="checkbox" data-row="${index}" ${candidate ? "checked" : ""}> В плане</label>` : ""}
        ${file.hash ? `<button type="button" class="menu_button clf-protect" data-row="${index}" aria-pressed="${manuallyProtected}">${manuallyProtected ? "Снять защиту" : "Защитить"}</button>` : ""}
    </li>`;
}

export function mountFiles(container) {
    const $root = $(container);
    $root.html(`<div class="clf-panel">
        <p>В отчёт входят бэкапы, найденные Data Maid SillyTavern.</p>
        <fieldset class="clf-rule"><legend>1. Правило</legend>
            <label>Старше <input id="clf-age" type="number" value="30" min="1" max="36500" step="1"> дней</label>
            <label>Тип <select id="clf-type"><option value="both">Чаты и настройки</option><option value="chatBackups">Чаты</option><option value="settingsBackups">Настройки</option></select></label>
            <div class="clf-toolbar"><button id="clf-refresh" class="menu_button" type="button">Пересканировать</button><button id="clf-preview" class="menu_button" type="button">Построить предпросмотр</button></div>
        </fieldset>
        <p id="clf-status" role="status"></p>
        <section class="clf-plan" aria-label="Предпросмотр"><h3>2. Предпросмотр</h3><p id="clf-summary" aria-live="polite"></p><ul id="clf-rows" class="clf-plan-rows"></ul></section>
        <section id="clf-actions" aria-label="Применить план" hidden><h3>3. Применить</h3><div class="clf-toolbar"><button id="clf-download" class="menu_button" type="button">Скачать ZIP</button><button id="clf-delete" class="menu_button" type="button">Удалить</button></div></section>
        <div id="clf-result" aria-live="polite"></div>
    </div>`);

    let report = null;
    let plan = null;
    let excluded = new Set();
    let busy = false;
    const isActive = () => container.isConnected && isModuleEnabled("cleaning");
    const rule = () => ({ days: Number($root.find("#clf-age").val()), type: $root.find("#clf-type").val() });
    const build = (source) => buildBackupPlan(source, rule(), { ...config(), excluded });
    const status = (text) => $root.find("#clf-status").text(text);
    const rows = () => plan?.rows ?? createSections(report ?? {}, rule().type).flatMap(({ files, title }) =>
        files.map((file) => ({ file, type: title, date: backupDate(file) })));

    function render() {
        const visibleRows = rows();
        let summary = "Постройте предпросмотр по выбранному правилу. Пока ничего не запланировано.";
        if (report && !visibleRows.length) summary = "Бэкапы выбранного типа не найдены.";
        else if (plan) summary = `Останется ${plan.keepCount} · К удалению ${plan.candidates.length} · Освободится ${volume(plan)}`;
        $root.find("#clf-summary").text(summary);
        $root.find("#clf-rows").html(visibleRows.map((row, index) => backupRow(row, index, Boolean(plan))).join(""));
        $root.find("#clf-actions").prop("hidden", !plan?.candidates.length);
        $root.find("button, input, select").prop("disabled", busy);
        $root.find("#clf-preview").prop("disabled", busy || !visibleRows.length);
    }

    async function scan() {
        plan = null;
        excluded = new Set();
        report = null;
        status("Сканирование бэкапов…");
        render();
        report = (await getDataMaidReport()).report;
        status("Список обновлён. Постройте предпросмотр.");
    }

    async function run(action) {
        if (busy || !isActive()) return;
        busy = true;
        render();
        try { await action(); }
        catch (error) { status(error.message); }
        finally { busy = false; render(); }
    }

    async function verifyPlan() {
        const { type } = rule();
        const previous = candidateSignature(plan);
        const previousReport = reportSignature(report, type);
        const fresh = await getDataMaidReport();
        if (!isActive()) return null;
        report = fresh.report;
        plan = build(report);
        if (reportSignature(report, type) !== previousReport || candidateSignature(plan) !== previous) {
            status("Отчёт изменился. Проверьте обновлённый план и выберите действие снова.");
            return null;
        }
        return { ...fresh, plan };
    }

    function showResult(result) {
        const list = (heading, items) => items.length ? `<h4>${heading} (${items.length})</h4><ul>${items.map((text) => `<li>${escapeHtml(text)}</li>`).join("")}</ul>` : "";
        $root.find("#clf-result").html(`<h3>Результат удаления</h3><p>Удалено: ${result.removed.length} · Осталось или не удалось проверить: ${result.remaining.length} · Уже отсутствовало: ${result.missing.length}</p>${list("Удалено", result.removed.map(label))}${list("Осталось или не удалось проверить", result.remaining.map(({ file, reason }) => `${label(file)}: ${reason}`))}${list("Уже отсутствовало", result.missing.map(label))}`);
    }

    $root.on("click", "#clf-refresh", () => run(scan));
    $root.on("input change", "#clf-age, #clf-type", () => {
        if (busy) return;
        plan = null;
        excluded = new Set();
        status("Правило изменилось. Постройте новый предпросмотр.");
        render();
    });
    $root.on("click", "#clf-preview", () => {
        if (busy || !report) return;
        try { plan = build(report); status(""); render(); }
        catch (error) { status(error.message); }
    });
    $root.on("change", ".clf-include", function () {
        const row = plan?.rows[Number(this.dataset.row)];
        if (busy || !row?.eligible) return;
        if (this.checked) excluded.delete(row.file.hash);
        else excluded.add(row.file.hash);
        plan = build(report);
        render();
        $root.find(`.clf-include[data-row="${plan.rows.findIndex(({ file }) => file.hash === row.file.hash)}"]`).trigger("focus");
    });
    $root.on("click", ".clf-protect", function () {
        if (busy) return;
        const hash = rows()[Number(this.dataset.row)]?.file.hash;
        if (!hash) return;
        const protectedFiles = config().protectedFiles;
        if (protectedFiles[hash]) delete protectedFiles[hash];
        else protectedFiles[hash] = true;
        saveSettings();
        plan = null;
        status("Защита изменена. Постройте новый предпросмотр.");
        render();
    });
    $root.on("click", "#clf-download", () => {
        if (!plan?.candidates.length) return;
        run(async () => {
            status("Проверка плана и подготовка ZIP…");
            const verified = await verifyPlan();
            if (!verified) return;
            const entries = [];
            for (const { file, sectionId } of verified.plan.candidates) {
                if (!isActive()) return;
                const blob = await getDataMaidFile(verified.token, file.hash);
                if (!blob) { await scan(); throw new Error("Файл исчез. Постройте и проверьте новый план."); }
                entries.push({ name: `${sectionId}/${file.hash}/${file.name.replace(/[\\/]/g, "_")}`, blob });
            }
            const zip = await createZip(entries);
            if (!isActive()) return;
            const url = URL.createObjectURL(zip);
            const link = Object.assign(document.createElement("a"), { href: url, download: `inkwell-backups-${Date.now()}.zip` });
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            status(`ZIP готов: ${entries.length} файлов.`);
        });
    });
    $root.on("click", "#clf-delete", () => {
        if (!plan?.candidates.length || busy) return;
        if (!confirm(`Удалить ${plan.candidates.length} файлов (${volume(plan)})? Действие необратимо.`)) return;
        run(async () => {
            status("Проверка подтверждённого плана…");
            const verified = await verifyPlan();
            if (!verified) return;
            status("Удаление подтверждённых файлов…");
            const result = await applyBackupDeletion(verified.plan.candidates, {
                fileExists: async (hash) => Boolean(await getDataMaidFile(verified.token, hash)),
                removeFile: (hash) => deleteDataMaidFiles(verified.token, [hash]),
                isActive,
            });
            showResult(result);
            if (isActive()) await scan();
        });
    });
    run(scan);
}
