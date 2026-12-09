"use client";

import { useEffect } from "react";
import { applyTheme, DEVICE_DARK_QUERY, readTheme, THEME_STORAGE_KEY } from "@/lib/theme";

export default function ThemeInitializer() {
  useEffect(() => {
    const device = window.matchMedia(DEVICE_DARK_QUERY);
    const update = () => applyTheme(readTheme());
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) update();
    };

    update();
    device.addEventListener("change", update);
    window.addEventListener("storage", onStorage);
    return () => {
      device.removeEventListener("change", update);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return null;
}
