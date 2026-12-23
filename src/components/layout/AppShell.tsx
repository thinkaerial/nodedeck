import { useEffect } from "react";
import { X } from "lucide-react";
import { Outlet } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { CommandPalette } from "../command-palette/CommandPalette";
import { useDeviceHeartbeat } from "../../lib/useDeviceHeartbeat";
import { useRealDevicesStore } from "../../state/realDevices";

export function AppShell() {
  useDeviceHeartbeat();
  const loadFromDb = useRealDevicesStore((s) => s.loadFromDb);
  const error = useRealDevicesStore((s) => s.error);
  const clearError = useRealDevicesStore((s) => s.clearError);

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
          <Outlet />
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
