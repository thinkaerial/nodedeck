import { create } from "zustand";
import { persist } from "zustand/middleware";

export type ThemeChoice = "dark" | "light" | "system";

interface ThemeState {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
}

const lightQuery = window.matchMedia("(prefers-color-scheme: light)");

function applyTheme(theme: ThemeChoice) {
  const root = document.documentElement;
  if (theme === "system") {
    root.dataset.theme = lightQuery.matches ? "light" : "dark";
  } else {
    root.dataset.theme = theme;
  }
}

export const useThemeStore = create<ThemeState>()(
  persist(
    (set) => ({
      theme: "dark",
      setTheme: (theme) => {
        applyTheme(theme);
        set({ theme });
      },
    }),
    { name: "nodedeck-theme" },
  ),
);

applyTheme(useThemeStore.getState().theme);
lightQuery.addEventListener("change", () => applyTheme(useThemeStore.getState().theme));
