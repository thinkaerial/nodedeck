import * as auth from "../ipc/auth";
import { useSessionStore } from "../state/session";
import { useRealDevicesStore } from "../state/realDevices";
import { useNetworkScannerStore } from "../state/networkScanner";
import { useFilesBrowserStore } from "../state/filesBrowser";
import { useTransfersStore } from "../state/transfers";
import { useSerialSessionStore } from "../state/serialSession";
import { useUIStore } from "../state/store";
import { disposeAllTerminals } from "../state/terminalSessions";

/** Signs the current account out and drops everything the client holds for it. */
export async function endSession() {
  disposeAllTerminals();
  useTransfersStore.getState().discardAll();
  await useSerialSessionStore.getState().close();
  await auth.logout().catch(() => {});
  useSerialSessionStore.setState({ selected: null, lines: [] });
  useTransfersStore.setState({ transfers: [], completed: {} });
  useRealDevicesStore.setState({ devices: [], loaded: false, loadError: null, error: null });
  useNetworkScannerStore.setState({ cidr: "", results: null, scannedAt: null });
  useFilesBrowserStore.setState({ remotePathByDevice: {}, localPath: null });
  useUIStore.setState({ commandPaletteOpen: false, selectedDeviceId: null, showDemoDevices: false });
  useSessionStore.setState({ user: null, unlocked: false });
}
