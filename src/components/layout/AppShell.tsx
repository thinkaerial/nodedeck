import { useEffect } from "react";
import { Loader2, X } from "lucide-react";
import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { CommandPalette } from "../command-palette/CommandPalette";
import { useDeviceHeartbeat } from "../../lib/useDeviceHeartbeat";
import { useRealDevicesStore } from "../../state/realDevices";
import { Button } from "../ui/Button";

/** Screens that work without the saved device list. */
const DEVICE_FREE = ["/network-tools", "/serial", "/settings", "/shares"];

export function AppShell() {
  useDeviceHeartbeat();
  const loadFromDb = useRealDevicesStore((s) => s.loadFromDb);
  const error = useRealDevicesStore((s) => s.error);
  const clearError = useRealDevicesStore((s) => s.clearError);
  const loaded = useRealDevicesStore((s) => s.loaded);
  const loadError = useRealDevicesStore((s) => s.loadError);
  const { pathname } = useLocation();
  const needsDevices = !DEVICE_FREE.includes(pathname);

  useEffect(() => {
    loadFromDb();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-bg-base text-text-primary">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        {error && (
          <div className="flex items-center gap-2 border-b border-status-error/30 bg-status-error/10 px-3 py-1.5 text-[12px] text-status-error">
            <span className="flex-1">{error}</span>
            <button onClick={clearError} aria-label="Dismiss">
              <X size={13} />
            </button>
          </div>
        )}
        <main className="min-h-0 flex-1 overflow-auto">
          {needsDevices && !loaded ? (
            <div className="flex items-center justify-center gap-2 py-16 text-[12px] text-text-tertiary">
              <Loader2 size={14} className="animate-spin" /> Loading devices…
            </div>
          ) : needsDevices && loadError ? (
            <div className="mx-auto max-w-md space-y-3 px-4 py-16 text-center">
              <div className="text-[13px] font-medium text-text-primary">Couldn't read your saved devices</div>
              <div className="break-words text-[12px] text-status-error">{loadError}</div>
              <div className="text-[11px] text-text-tertiary">
                Your devices have not been removed. If macOS asked for Keychain access, allow it and try again.
              </div>
              <Button size="sm" variant="primary" onClick={() => void loadFromDb()}>
                Retry
              </Button>
            </div>
          ) : (
            <Outlet />
          )}
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
