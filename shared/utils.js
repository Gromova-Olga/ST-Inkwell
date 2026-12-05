export function escapeHtml(str) {
    return String(str ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export function escapeHtmlWithBreaks(str) {
    return escapeHtml(str).replace(/\n/g, "<br>");
}

export function downloadText(filename, content, mime = "text/plain;charset=utf-8") {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
}

export function copyToClipboard(text) {
    return navigator.clipboard.writeText(text);
}

/**
 * Делает modalEl перетаскиваемым за handleEl. Поддерживает мышь и тач,
 * ограничивает окно границами вьюпорта. Используется и главным окном
 * с вкладками, и плавающими поповерами поверх него.
 */
export function makeDraggable(modalEl, handleEl, { minWidth = 0 } = {}) {
    if (!modalEl || !handleEl) return;
    let drag;
    handleEl.addEventListener("pointerdown", (event) => {
        if (drag || !event.isPrimary || event.button !== 0 || window.innerWidth < minWidth) return;
        if (event.target.closest("button, input, select, textarea, a, [role=button], .stt-header-actions")) return;
        const rect = modalEl.getBoundingClientRect();
        drag = { id: event.pointerId, x: event.clientX - rect.left, y: event.clientY - rect.top };
        handleEl.setPointerCapture(event.pointerId);
        event.preventDefault();
    });
    handleEl.addEventListener("pointermove", (event) => {
        if (event.pointerId !== drag?.id || window.innerWidth < minWidth) return;
        const maxX = document.documentElement.clientWidth - modalEl.offsetWidth;
        const maxY = document.documentElement.clientHeight - modalEl.offsetHeight;
        Object.assign(modalEl.style, {
            transform: "none", marginLeft: "0", marginTop: "0", right: "auto", bottom: "auto",
            left: `${Math.max(0, Math.min(event.clientX - drag.x, maxX))}px`,
            top: `${Math.max(0, Math.min(event.clientY - drag.y, maxY))}px`,
        });
    });
    handleEl.addEventListener("lostpointercapture", () => { drag = null; });
}

/** Изолирует скролл/тач внутри элемента от движка чата SillyTavern. */
export function isolateScroll(el) {
    if (!el) return;
    const stop = (e) => e.stopPropagation();
    ["touchstart", "touchmove", "touchend", "wheel"].forEach((evt) =>
        el.addEventListener(evt, stop, { passive: true })
    );
}
