import { create } from "zustand";
import * as serial from "../ipc/serial";

interface SerialSessionState {
  selected: string | null;
  baudRate: string;
  parity: string;
  stopBits: string;
  flowControl: string;
  sessionId: string | null;
  lines: string[];
  setSelected: (path: string | null) => void;
  setConfig: (config: Partial<Pick<SerialSessionState, "baudRate" | "parity" | "stopBits" | "flowControl">>) => void;
  open: () => Promise<void>;
  close: () => Promise<void>;
  send: (data: string) => Promise<void>;
}

// Event listeners live with the store, not the screen, so output keeps being
// collected (and a closed port is noticed) while the user is on another tab.
// Events that arrive before openPort() returns its id are held in `early`.
let listening: Promise<unknown> | null = null;
let opening = false;
let early: [string, () => void][] = [];

function deliver(sid: string, run: () => void) {
  if (sid === useSerialSessionStore.getState().sessionId) run();
  else if (opening) early.push([sid, run]);
}

function appendLine(data: string) {
  useSerialSessionStore.setState((s) => ({ lines: [...s.lines.slice(-2000), data] }));
}

function ensureListeners() {
  listening ??= Promise.all([
    serial.onSerialData((sid, data) => deliver(sid, () => appendLine(data))),
    serial.onSerialClosed((sid) =>
      deliver(sid, () => {
        appendLine("\n[session closed]");
        useSerialSessionStore.setState({ sessionId: null });
      }),
    ),
  ]).catch((e) => {
    listening = null;
    throw e;
  });
  return listening;
}

export const useSerialSessionStore = create<SerialSessionState>((set, get) => ({
  selected: null,
  baudRate: "57600",
  parity: "none",
  stopBits: "1",
  flowControl: "none",
  sessionId: null,
  lines: [],
  setSelected: (path) => set({ selected: path }),
  setConfig: (config) => set(config),
  open: async () => {
    const { selected, baudRate, parity, stopBits, flowControl } = get();
    if (!selected) return;
    set({ lines: [] });
    await ensureListeners();
    opening = true;
    try {
      const sessionId = await serial.openPort(selected, Number(baudRate), parity, stopBits, flowControl);
      set({ sessionId });
      early.filter(([sid]) => sid === sessionId).forEach(([, run]) => run());
    } finally {
      opening = false;
      early = [];
    }
  },
  close: async () => {
    const { sessionId } = get();
    set({ sessionId: null });
    if (sessionId) await serial.closePort(sessionId).catch(() => {});
  },
  send: async (data) => {
    const { sessionId } = get();
    if (sessionId) await serial.writePort(sessionId, data);
  },
}));
