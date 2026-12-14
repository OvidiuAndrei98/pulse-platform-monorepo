import { normalizeStudioSearch } from "@packages/app-core/studio/filters";

let serial = 0;
export type StudioOption = { value: string; label: string; subtitle?: string; image?: string };

// Both web clients serve the same local cover. Keep the fallback out of event data.
const defaultCover = "/party-event.webp";
export function studioEventCover(url?: string | null) {
  return url?.trim() || defaultCover;
}

export function restoreEventCover(image: HTMLImageElement) {
  if (image.getAttribute("src") !== defaultCover) image.src = defaultCover;
}

type Choices = {
  label: string;
  value: string;
  options: readonly StudioOption[];
  eventPicker?: boolean;
  testId?: string;
  empty: string;
  search: string;
  change(value: string): void;
  dismiss(): void;
};

// Shared by Expo Web and Next. Keep the popup inside its owning dialog, including
// native <dialog> top layers and React Native Web modals with a focus trap.
export function openStudioChoice(anchor: HTMLElement, config: Choices) {
  const panel = document.createElement("div");
  const list = document.createElement("div");
  list.id = "studio-choices-" + String(++serial);
  list.role = "listbox";
  list.setAttribute("aria-label", config.label);
  list.style.cssText = "min-height:0;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin";
  panel.style.cssText = "position:fixed;inset:auto;margin:0;z-index:2147483640;box-sizing:border-box;display:flex;flex-direction:column;background:#1d1d23;color:#fafafd;border:1px solid #ffffff1f;border-radius:16px;padding:6px;box-shadow:0 12px 30px #0005;font:500 14px/1.35 Inter,system-ui,sans-serif;letter-spacing:-.02em";
  panel.dataset.escapeLayer = "listbox";
  panel.dataset.testid = config.testId || "studio-choice";
  const searchable = config.eventPicker || config.options.length > 7;
  const input = searchable ? document.createElement("input") : null;
  anchor.setAttribute("aria-controls", list.id);
  if (input) {
    input.type = "text";
    input.role = "combobox";
    input.autocomplete = "off";
    input.placeholder = config.search;
    input.setAttribute("aria-label", config.search);
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", list.id);
    input.setAttribute("aria-expanded", "true");
    input.style.cssText = "width:100%;box-sizing:border-box;background:transparent;color:inherit;font:inherit;outline:none;border:none;border-bottom:1px solid #ffffff20;padding:12px;min-height:42px;margin-bottom:5px";
    panel.append(input);
  } else list.tabIndex = -1;
  panel.append(list);
  const owner = anchor.closest("dialog[open],[aria-modal=true],[role=dialog]") ?? document.body;
  if ("showPopover" in panel) panel.popover = "manual";
  owner.appendChild(panel);
  panel.showPopover?.();
  const controller = new AbortController();
  const { signal } = controller;
  const target = input || list;
  const clean = () => {
    controller.abort();
    panel.remove();
    anchor.removeAttribute("aria-controls");
  };
  function close(focus = true) {
    if (signal.aborted) return;
    clean();
    config.dismiss();
    if (focus && anchor.isConnected) anchor.focus({ preventScroll: true });
  }
  function position() {
    const rect = anchor.getBoundingClientRect();
    const below = innerHeight - rect.bottom - 20;
    const above = rect.top - 20;
    if (!rect.width || rect.bottom < 0 || rect.top > innerHeight || rect.right < 0 || rect.left > innerWidth) return close(false);
    const width = Math.min(innerWidth - 24, searchable ? 324 : rect.width <= 56 ? 228 : rect.width);
    const up = below < Math.min(panel.scrollHeight + 2, 396) && above > below;
    const left = rect.width <= 56 ? rect.right - width : rect.left;
    Object.assign(panel.style, {
      width: width + "px", maxHeight: Math.min(396, Math.max(100, up ? above : below)) + "px",
      left: Math.max(12, Math.min(innerWidth - width - 12, left)) + "px",
      top: up ? "auto" : rect.bottom + 8 + "px", bottom: up ? innerHeight - rect.top + 8 + "px" : "auto",
    });
  }
  let index = 0;
  let rows: HTMLElement[] = [];
  let visible: readonly StudioOption[] = [];
  function highlight(next: number, reveal = true) {
    if (!rows.length) return;
    index = (next + rows.length) % rows.length;
    rows.forEach((row, i) => {
      row.style.background = i === index ? "#ffffff13" : visible[i]?.value === config.value ? "#ffffff09" : "transparent";
    });
    const row = rows[index]!;
    target.setAttribute("aria-activedescendant", row.id);
    if (reveal) row.scrollIntoView({ block: "nearest" });
  }
  function choose(i: number) {
    const option = visible[i];
    if (!option) return;
    close();
    if (config.value !== option.value) config.change(option.value);
  }
  function paint() {
    const term = normalizeStudioSearch(input?.value || "");
    visible = config.options.filter(item => normalizeStudioSearch(item.label + " " + (item.subtitle || "")).includes(term));
    list.replaceChildren();
    target.removeAttribute("aria-activedescendant");
    rows = visible.map((item, i) => {
      const row = document.createElement("div");
      row.id = list.id + "-" + i;
      row.role = "option";
      row.dataset.value = item.value;
      row.setAttribute("aria-selected", String(item.value === config.value));
      row.style.cssText = "box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:12px;min-height:" +
        (config.eventPicker ? 62 : 42) + "px;padding:7px 11px;border-radius:11px";
      if (config.eventPicker) {
        const image = document.createElement("img");
        image.alt = "";
        image.onerror = () => restoreEventCover(image);
        image.src = studioEventCover(item.image);
        image.style.cssText = "width:50px;height:40px;border-radius:9px;object-fit:cover;flex:none";
        row.append(image);
      }
      const text = document.createElement("span");
      text.textContent = item.label;
      text.style.cssText = "flex:1;overflow-wrap:anywhere";
      if (item.subtitle) {
        const meta = document.createElement("small");
        meta.textContent = item.subtitle;
        meta.style.cssText = "display:block;font-size:12px;color:#b9b9c6;margin-top:3px";
        text.append(meta);
      }
      row.append(text);
      if (item.value === config.value) {
        const mark = document.createElement("span");
        mark.textContent = "✓";
        mark.setAttribute("aria-hidden", "true");
        mark.style.cssText = "color:#ff3467;font-size:18px";
        row.append(mark);
      }
      row.onpointerenter = () => highlight(i, false);
      row.onclick = () => choose(i);
      list.append(row);
      return row;
    });
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.textContent = config.empty;
      empty.style.cssText = "margin:14px;color:#b9b9c6";
      list.append(empty);
    }
    position();
    highlight(Math.max(0, visible.findIndex(item => item.value === config.value)));
  }
  paint();
  if (input) input.oninput = paint;
  window.addEventListener("keydown", event => {
    if (event.isComposing) return;
    const key = event.key;
    if (!["Tab","Escape","Enter","ArrowUp","ArrowDown","Home","End"," "].includes(key)) return;
    if (input && key === " ") return;
    event.stopImmediatePropagation();
    if (key !== "Tab") event.preventDefault();
    // React Native Web handles modal dismissal on keyup. Consume the paired
    // release as well, even though the listbox disappears on keydown.
    if (key === "Escape") {
      const release = new AbortController();
      const clear = () => release.abort();
      window.addEventListener("keyup", e => {
        if (e.key !== "Escape") return;
        e.stopImmediatePropagation();
        clear();
      }, { capture: true, signal: release.signal });
      window.addEventListener("blur", clear, { once: true, signal: release.signal });
      window.setTimeout(clear, 1500);
    }
    if (key === "Tab" || key === "Escape") close();
    else if (key === "Enter" || key === " ") choose(index);
    else highlight(key === "Home" ? 0 : key === "End" ? rows.length - 1 : index + (key === "ArrowDown" ? 1 : -1));
  }, { capture: true, signal });
  window.addEventListener("pointerdown", e => {
    if (!panel.contains(e.target as Node) && !anchor.contains(e.target as Node)) close(false);
  }, { capture: true, signal });
  window.addEventListener("scroll", event => {
    if (!panel.contains(event.target as Node)) position();
  }, { capture: true, signal });
  window.addEventListener("resize", position, { signal });
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    panel.animate([{ opacity: 0, transform: "translateY(-3px)" }, { opacity: 1, transform: "none" }], { duration: 140, easing: "ease-out" });
  }
  target.focus({ preventScroll: true });
  return clean;
}
