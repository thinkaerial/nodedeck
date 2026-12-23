import { create } from "zustand";
import type { Device, DeviceType } from "../mocks/types";
import type { ConnectionParams } from "../ipc/types";
import * as db from "../ipc/db";

export interface RealDevice extends Device {
  isReal: true;
  connection: ConnectionParams;
}

/** `groupId` of a real device that isn't in any custom group. */
export const NO_GROUP = "grp-real";

function toDbDevice(d: RealDevice): db.DbDevice {
  return {
    id: d.id,
    alias: d.alias,
    device_type: d.deviceType,
    ip: d.ip,
    hostname: d.hostname,
    mac_vendor: d.macVendor ?? null,
    group_id: d.groupId ?? null,
    tags: d.tags,
    ssh_port: d.sshPort,
    username: d.connection.username,
    password: d.connection.password,
    private_key_path: d.connection.private_key_path ?? null,
    private_key_passphrase: d.connection.private_key_passphrase ?? null,
    use_agent: d.connection.use_agent ?? false,
  };
}

function fromDbDevice(row: db.DbDevice): RealDevice {
  return {
    id: row.id,
    alias: row.alias,
    deviceType: row.device_type as DeviceType,
    status: "connecting",
    ip: row.ip,
    hostname: row.hostname,
    macVendor: row.mac_vendor ?? undefined,
    groupId: row.group_id ?? NO_GROUP,
    tags: row.tags,
    lastSeen: "unknown",
    sshPort: row.ssh_port,
    isReal: true,
    connection: {
      host: row.ip,
      port: row.ssh_port,
      username: row.username,
      password: row.password,
      private_key_path: row.private_key_path ?? undefined,
      private_key_passphrase: row.private_key_passphrase ?? undefined,
      use_agent: row.use_agent,
    },
  };
}

/** One-time migration from the old localStorage-only persistence. */
const LEGACY_KEY = "nodedeck-real-devices";
function readLegacyLocalStorage(): RealDevice[] {
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return parsed?.state?.devices ?? [];
  } catch {
    return [];
  }
}

interface RealDevicesState {
  devices: RealDevice[];
  loaded: boolean;
  /** Set when the list couldn't be read — `devices` being empty then means nothing. */
  loadError: string | null;
  /** Last load/save/delete failure, shown app-wide until dismissed. */
  error: string | null;
  clearError: () => void;
  loadFromDb: () => Promise<void>;
  addDevice: (device: RealDevice) => Promise<void>;
  updateDevice: (id: string, patch: Partial<RealDevice>) => Promise<void>;
  setStatus: (id: string, status: RealDevice["status"], lastSeen?: string) => void;
  removeDevice: (id: string) => Promise<void>;
  /** Mirrors what the backend does to members when a group is deleted. */
  clearGroup: (groupId: string) => void;
}

/**
 * Backed by embedded SQLite (`core/db.rs` — bundled SQLite, no separate
 * install), not local storage. `loadFromDb` hydrates on app start and
 * migrates any devices left over from the pre-SQLite localStorage-only
 * version. Writes go to the DB first; the in-memory list only changes once the
 * write succeeded, and failures are both recorded in `error` and re-thrown.
 */
export const useRealDevicesStore = create<RealDevicesState>((set, get) => ({
  devices: [],
  loaded: false,
  loadError: null,
  error: null,
  clearError: () => set({ error: null }),
  loadFromDb: async () => {
    set({ loadError: null });
    try {
      const rows = await db.listDevices();
      let devices = rows.map(fromDbDevice);
      if (devices.length === 0) {
        const legacy = readLegacyLocalStorage();
        if (legacy.length > 0) {
          await Promise.all(legacy.map((d) => db.saveDevice(toDbDevice(d))));
          localStorage.removeItem(LEGACY_KEY);
          devices = legacy;
        }
      }
      // Keep live status for devices we already had (reload after import).
      const previous = new Map(get().devices.map((d) => [d.id, d]));
      devices = devices.map((d) => {
        const old = previous.get(d.id);
        return old ? { ...d, status: old.status, lastSeen: old.lastSeen } : d;
      });
      set({ devices, loaded: true });
    } catch (e) {
      // A failed reload keeps the list already on screen and only reports it.
      if (get().devices.length > 0) set({ loaded: true, error: `Could not reload devices: ${String(e)}` });
      else set({ loaded: true, loadError: String(e) });
    }
  },
  addDevice: async (device) => {
    try {
      await db.saveDevice(toDbDevice(device));
    } catch (e) {
      set({ error: `Could not save ${device.alias}: ${String(e)}` });
      throw e;
    }
    set((s) => ({ devices: [...s.devices.filter((d) => d.id !== device.id), device] }));
  },
  updateDevice: async (id, patch) => {
    const current = get().devices.find((d) => d.id === id);
    if (!current) return;
    try {
      await db.saveDevice(toDbDevice({ ...current, ...patch }));
    } catch (e) {
      set({ error: `Could not save ${current.alias}: ${String(e)}` });
      throw e;
    }
    set((s) => ({
      devices: s.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  },
  // In-memory only, deliberately not persisted — status/lastSeen are derived
  // from live reachability checks (heartbeat, reconnect), not real device
  // config, so writing them to SQLite on every 20s heartbeat tick for every
  // saved device was pure overhead with no value (they'd be stale the next
  // time the app opens anyway).
  setStatus: (id, status, lastSeen) => {
    set((s) => ({
      devices: s.devices.map((d) => (d.id === id ? { ...d, status, ...(lastSeen ? { lastSeen } : {}) } : d)),
    }));
  },
  removeDevice: async (id) => {
    try {
      await db.deleteDevice(id);
    } catch (e) {
      set({ error: `Could not remove device: ${String(e)}` });
      throw e;
    }
    set((s) => ({ devices: s.devices.filter((d) => d.id !== id) }));
  },
  clearGroup: (groupId) => {
    set((s) => ({
      devices: s.devices.map((d) => (d.groupId === groupId ? { ...d, groupId: NO_GROUP } : d)),
    }));
  },
}));
