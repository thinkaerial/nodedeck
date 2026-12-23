import { beforeEach, describe, expect, it } from "vitest";
import { useRealDevicesStore } from "./realDevices";
import { useTransfersStore } from "./transfers";
import { callsTo, mockCommands } from "../test/tauri";
import { dbDevice, realDevice } from "../test/fixtures";

beforeEach(() => {
  useRealDevicesStore.setState({ devices: [], loaded: false, loadError: null, error: null });
  useTransfersStore.setState({ transfers: [], completed: {} });
});

describe("real devices", () => {
  it("records a load failure instead of reporting an empty list", async () => {
    mockCommands({
      db_list_devices: () => {
        throw "keychain access denied";
      },
    });
    await useRealDevicesStore.getState().loadFromDb();
    expect(useRealDevicesStore.getState().loadError).toBe("keychain access denied");
  });

  it("keeps use_agent through load and save", async () => {
    mockCommands({ db_list_devices: () => [dbDevice({ use_agent: true })] });
    await useRealDevicesStore.getState().loadFromDb();
    expect(useRealDevicesStore.getState().devices[0].connection.use_agent).toBe(true);
    await useRealDevicesStore.getState().updateDevice("d1", { alias: "renamed" });
    expect(callsTo("db_save_device")[0]).toMatchObject({ device: { alias: "renamed", use_agent: true } });
  });

  it("does not add a device the backend rejected", async () => {
    mockCommands({
      db_save_device: () => {
        throw "id belongs to another account";
      },
    });
    await expect(useRealDevicesStore.getState().addDevice(realDevice())).rejects.toBeTruthy();
    expect(useRealDevicesStore.getState().devices).toEqual([]);
    expect(useRealDevicesStore.getState().error).toContain("another account");
  });
});

describe("transfers", () => {
  const args = {
    deviceId: "d1",
    connection: realDevice().connection,
    name: "a.bin",
    dir: "up" as const,
    localPath: "/l/a.bin",
    remotePath: "/r/a.bin",
  };

  /** Uploads stay pending until cancelled, like the backend. */
  function pendingUploads() {
    let reject: (reason: string) => void = () => {};
    mockCommands({
      sftp_upload: () => new Promise((_, r) => (reject = r)),
      transfer_cancel: () => reject("transfer cancelled"),
    });
  }

  const only = () => useTransfersStore.getState().transfers[0];
  const tick = () => new Promise((r) => setTimeout(r));

  it("pauses, then resumes a partial file", async () => {
    pendingUploads();
    void useTransfersStore.getState().start(args);
    await tick();
    useTransfersStore.setState({ transfers: [{ ...only(), sent: 100, total: 200 }] });
    await useTransfersStore.getState().pause(only().id);
    await tick();
    expect(only().status).toBe("paused");
    void useTransfersStore.getState().resume(only().id);
    await tick();
    expect(callsTo("sftp_upload").map((a) => a?.resume)).toEqual([false, true]);
  });

  it("restarts from scratch when nothing had been written", async () => {
    pendingUploads();
    void useTransfersStore.getState().start(args);
    await tick();
    await useTransfersStore.getState().pause(only().id);
    await tick();
    void useTransfersStore.getState().resume(only().id);
    await tick();
    expect(callsTo("sftp_upload").map((a) => a?.resume)).toEqual([false, false]);
  });

  it("cancels a running transfer when discarded", async () => {
    pendingUploads();
    void useTransfersStore.getState().start(args);
    await tick();
    useTransfersStore.getState().discard(only().id);
    expect(callsTo("transfer_cancel")).toHaveLength(1);
    expect(useTransfersStore.getState().transfers).toEqual([]);
  });
});
