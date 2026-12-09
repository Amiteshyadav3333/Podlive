export const THEME_STORAGE_KEY = "podlive-theme";
export const THEME_CHANGE_EVENT = "podlive-theme-change";
export const DEVICE_DARK_QUERY = "(prefers-color-scheme: dark)";

export type ThemePreference = "light" | "dark" | "system";

export function normalizeTheme(value: string | null): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

export function readTheme(): ThemePreference {
  try {
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return normalizeTheme(document.documentElement.dataset.themePreference ?? null);
  }
}

export function applyTheme(preference: ThemePreference) {
  const dark = preference === "dark" ||
    (preference === "system" && window.matchMedia(DEVICE_DARK_QUERY).matches);
  const root = document.documentElement;
  root.dataset.themePreference = preference;
  root.dataset.theme = dark ? "dark" : "light";
  root.classList.toggle("dark", dark);
}

export function saveTheme(preference: ThemePreference) {
  applyTheme(preference);
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // The theme still applies for the current page when storage is unavailable.
  }
  window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
}

// Static values shared with the client preference code. This runs before the page paints.
export const themeBootstrap = `(() => {
  let preference = "system";
  try {
    const saved = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    if (saved === "light" || saved === "dark") preference = saved;
  } catch {}
  const root = document.documentElement;
  const dark = preference === "dark" || (preference === "system" && matchMedia(${JSON.stringify(DEVICE_DARK_QUERY)}).matches);
  root.dataset.themePreference = preference;
  root.dataset.theme = dark ? "dark" : "light";
  root.classList.toggle("dark", dark);
})();`;
