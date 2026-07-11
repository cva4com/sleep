/**
 * Minimal i18n loader.
 * - Reads locales/index.json to discover which languages exist and where their
 *   JSON files live on disk.
 * - Fetches the selected language file and applies it to any element carrying
 *   a data-i18n="some.dotted.key" attribute (textContent) or
 *   data-i18n-attr="placeholder:some.key|title:some.other" (attribute values).
 *
 * To add a language: drop a new locales/xx.json (copy an existing one and
 * translate the values) and add one line to locales/index.json. Nothing else
 * in the code needs to change.
 */
const I18N = (() => {
  let catalog = {};
  let currentLang = null;
  let manifest = null;

  function get(key) {
    return key.split(".").reduce((o, k) => (o && o[k] !== undefined ? o[k] : null), catalog);
  }

  function applyToDom() {
    document.documentElement.lang = currentLang;

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const val = get(el.getAttribute("data-i18n"));
      if (val !== null) el.textContent = val;
    });

    document.querySelectorAll("[data-i18n-attr]").forEach((el) => {
      el.getAttribute("data-i18n-attr")
        .split("|")
        .forEach((pair) => {
          const [attr, key] = pair.split(":").map((s) => s.trim());
          const val = get(key);
          if (val !== null) el.setAttribute(attr, val);
        });
    });

    document.dispatchEvent(new CustomEvent("i18n:changed", { detail: { lang: currentLang } }));
  }

  async function loadManifest() {
    if (manifest) return manifest;
    try {
      const res = await fetch("locales/index.json");
      manifest = await res.json();
    } catch (e) {
      // Fallback if the page was opened directly as a file:// URL and the
      // browser blocks local fetches. Vietnamese + English still work.
      console.warn("Could not load locales/index.json, using built-in fallback list.", e);
      manifest = {
        default: "en",
        languages: [
          { code: "en", file: "locales/en.json" },
          { code: "vi", file: "locales/vi.json" },
        ],
      };
    }
    return manifest;
  }

  async function setLanguage(code) {
    const m = await loadManifest();
    const entry = m.languages.find((l) => l.code === code) || m.languages[0];
    const res = await fetch(entry.file);
    catalog = await res.json();
    currentLang = entry.code;
    localStorage.setItem("sleepcycle_lang", entry.code);
    applyToDom();
  }

  async function init() {
    const m = await loadManifest();
    const saved = localStorage.getItem("sleepcycle_lang");
    const browserLang = (navigator.language || "en").slice(0, 2);
    const supported = m.languages.map((l) => l.code);
    const startLang =
      (saved && supported.includes(saved) && saved) ||
      (supported.includes(browserLang) && browserLang) ||
      m.default;

    const select = document.getElementById("langSelect");
    if (select) {
      select.innerHTML = m.languages
        .map((l) => `<option value="${l.code}">${l.flag ? l.flag + " " : ""}${l.name || l.code}</option>`)
        .join("");
      select.value = startLang;
      select.addEventListener("change", (e) => setLanguage(e.target.value));
    }

    // meta.name/flag come from each file itself, so patch labels in once loaded
    for (const lang of m.languages) {
      try {
        const res = await fetch(lang.file);
        const data = await res.json();
        lang.name = data.meta?.name || lang.code;
        lang.flag = data.meta?.flag || "";
      } catch (e) {
        /* ignore, keep code as label */
      }
    }
    if (select) {
      select.innerHTML = m.languages
        .map((l) => `<option value="${l.code}">${l.flag ? l.flag + " " : ""}${l.name}</option>`)
        .join("");
      select.value = startLang;
    }

    await setLanguage(startLang);
  }

  return { init, setLanguage, get: () => catalog, lang: () => currentLang };
})();
