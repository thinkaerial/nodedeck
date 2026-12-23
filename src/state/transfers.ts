import { create } from "zustand";
import { uploadFile, downloadFile, cancelTransfer, onTransferProgress } from "../ipc/sftp";
import type { ConnectionParams } from "../ipc/types";

export interface Transfer {
  id: string;
  deviceId: string;
  name: string;
  dir: "up" | "down";
  connection: ConnectionParams;
  localPath: string;
  remotePath: string;
  sent: number;
  total: number;
  status: "running" | "paused" | "done" | "error";
  /** Pause requested, backend not stopped yet. */
  pausing?: boolean;
  error?: string;
}

/** The string the backend rejects with after `transfer_cancel`. */
const CANCELLED = "transfer cancelled";

interface TransfersState {
  transfers: Transfer[];
  /** Bumped per device whenever a transfer finishes, so file panes can re-list. */
  completed: Record<string, number>;
  start: (args: Pick<Transfer, "deviceId" | "connection" | "name" | "dir" | "localPath" | "remotePath">) => Promise<void>;
  pause: (id: string) => Promise<void>;
  resume: (id: string, connection?: ConnectionParams) => Promise<void>;
  /** Removes a transfer from the list, stopping it first if it is running. */
  discard: (id: string) => void;
  /** Stops and drops every transfer, or only one device's. */
  discardAll: (deviceId?: string) => void;
}

function patch(id: string, changes: Partial<Transfer>) {
  useTransfersStore.setState((s) => ({
    transfers: s.transfers.map((t) => (t.id === id ? { ...t, ...changes } : t)),
  }));
}

let listening: Promise<unknown> | null = null;

function ensureProgressListener() {
  listening ??= onTransferProgress((id, sent, total) => patch(id, { sent, total })).catch((e) => {
    listening = null;
    throw e;
  });
  return listening;
}

async function run(id: string, resume: boolean) {
  const t = useTransfersStore.getState().transfers.find((x) => x.id === id);
  if (!t) return;
  try {
    await ensureProgressListener();
    if (t.dir === "up") await uploadFile(t.connection, t.localPath, t.remotePath, id, resume);
    else await downloadFile(t.connection, t.remotePath, t.localPath, id, resume);
    patch(id, { status: "done", pausing: false });
    useTransfersStore.setState((s) => ({
      completed: { ...s.completed, [t.deviceId]: (s.completed[t.deviceId] ?? 0) + 1 },
    }));
  } catch (e) {
    if (String(e) === CANCELLED) patch(id, { status: "paused", pausing: false });
    else patch(id, { status: "error", pausing: false, error: String(e) });
  }
}

export const useTransfersStore = create<TransfersState>((set, get) => ({
  transfers: [],
  completed: {},
  start: async (args) => {
    const id = crypto.randomUUID();
    set((s) => ({ transfers: [{ ...args, id, sent: 0, total: 0, status: "running" }, ...s.transfers] }));
    await run(id, false);
  },
  pause: async (id) => {
    patch(id, { pausing: true });
    try {
      await cancelTransfer(id);
    } catch (e) {
      patch(id, { pausing: false, error: String(e) });
    }
  },
  resume: async (id, connection) => {
    const t = get().transfers.find((x) => x.id === id);
    if (!t || t.status === "running" || t.status === "done") return;
    patch(id, { status: "running", error: undefined, ...(connection ? { connection } : {}) });
    // Only continue a partial file if this transfer actually wrote part of it;
    // otherwise an older file at the destination would be appended to.
    await run(id, t.sent > 0);
  },
  discard: (id) => {
    if (get().transfers.find((t) => t.id === id)?.status === "running") cancelTransfer(id).catch(() => {});
    set((s) => ({ transfers: s.transfers.filter((t) => t.id !== id) }));
  },
  discardAll: (deviceId) => {
    get()
      .transfers.filter((t) => !deviceId || t.deviceId === deviceId)
      .forEach((t) => get().discard(t.id));
  },
}));
