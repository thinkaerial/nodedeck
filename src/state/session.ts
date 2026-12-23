import { create } from "zustand";
import { persist } from "zustand/middleware";

interface SessionState {
  unlocked: boolean;
  /** Account whose app state is currently loaded. Survives auto-lock, cleared on switch account. */
  user: string | null;
  autoLockMinutes: number;
  signIn: (user: string) => void;
  setUnlocked: (unlocked: boolean) => void;
  setAutoLockMinutes: (minutes: number) => void;
}

/** `unlocked` is intentionally NOT persisted — every app launch starts locked. */
export const useSessionStore = create<SessionState>()(
  persist(
    (set) => ({
      unlocked: false,
      user: null,
      autoLockMinutes: 10,
      signIn: (user) => set({ user, unlocked: true }),
      setUnlocked: (unlocked) => set({ unlocked }),
      setAutoLockMinutes: (autoLockMinutes) => set({ autoLockMinutes }),
    }),
    {
      name: "nodedeck-session-prefs",
      partialize: (state) => ({ autoLockMinutes: state.autoLockMinutes }),
    },
  ),
);
