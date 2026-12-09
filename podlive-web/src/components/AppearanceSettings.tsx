"use client";

import { useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { readTheme, saveTheme, THEME_CHANGE_EVENT, THEME_STORAGE_KEY, type ThemePreference } from "@/lib/theme";

const options = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "Device default", icon: Monitor },
] as const;

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === THEME_STORAGE_KEY || event.key === null) onChange();
  };
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(THEME_CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

const defaultPreference = (): ThemePreference => "system";

export default function AppearanceSettings() {
  const selected = useSyncExternalStore(subscribe, readTheme, defaultPreference);
  return (
    <section id="appearance" className="appearance-settings scroll-mt-20 rounded-2xl border p-4 sm:p-6">
      <h2 className="text-lg font-bold">Appearance</h2>
      <fieldset className="mt-4">
        <legend className="sr-only">App theme</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {options.map(({ value, label, icon: Icon }) => (
            <label key={value} className="appearance-option flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 text-sm font-semibold">
              <Icon aria-hidden="true" className="size-5 shrink-0" />
              <span className="flex-1">{label}</span>
              <input type="radio" name="theme" value={value} checked={selected === value} onChange={() => saveTheme(value)} className="size-4 shrink-0 accent-indigo-500" />
            </label>
          ))}
        </div>
        <p className="appearance-hint mt-3 text-sm">Device default follows your system’s light or dark appearance.</p>
      </fieldset>
    </section>
  );
}
