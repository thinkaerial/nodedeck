import { create } from "zustand";
import { uploadFile, downloadFile, onTransferProgress } from "../ipc/sftp";
import type { ConnectionParams } from "../ipc/types";

export interface Transfer {
  id: string;
  deviceId: string;
  name: string;
  dir: "up" | "down";
  sent: number;
  total: number;
  status: "running" | "done" | "error";
  error?: string;
}

interface TransfersState {
  transfers: Transfer[];
  /** Bumped per device whenever a transfer finishes, so file panes can re-list. */
  completed: Record<string, number>;
  start: (args: {
    deviceId: string;
    connection: ConnectionParams;
    name: string;
    dir: "up" | "down";
    localPath: string;
    remotePath: string;
  }) => Promise<void>;
  dismiss: (id: string) => void;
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

export const useTransfersStore = create<TransfersState>((set) => ({
  transfers: [],
  completed: {},
  start: async ({ deviceId, connection, name, dir, localPath, remotePath }) => {
    const id = crypto.randomUUID();
    set((s) => ({
      transfers: [{ id, deviceId, name, dir, sent: 0, total: 0, status: "running" }, ...s.transfers],
    }));
    try {
      await ensureProgressListener();
      if (dir === "up") await uploadFile(connection, localPath, remotePath, id);
      else await downloadFile(connection, remotePath, localPath, id);
      patch(id, { status: "done" });
      set((s) => ({ completed: { ...s.completed, [deviceId]: (s.completed[deviceId] ?? 0) + 1 } }));
    } catch (e) {
      patch(id, { status: "error", error: String(e) });
    }
  },
  dismiss: (id) => set((s) => ({ transfers: s.transfers.filter((t) => t.id !== id) })),
}));
