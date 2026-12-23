import { useEffect, useRef } from "react";
import { Plus, X } from "lucide-react";
import { useDevice, useDeviceConnection } from "../../lib/useDevice";
import { quickCommands } from "../../mocks/data";
import { Button } from "../../components/ui/Button";
import { cn } from "../../lib/cn";
import type { ConnectionParams } from "../../ipc/types";
import {
  useTerminalTabsStore,
  attachTerminal,
  addTerminalTab,
  closeTerminalTab,
  selectTerminalTab,
  sendTerminalCommand,
} from "../../state/terminalSessions";

const MOCK_OUTPUT = [
  "pi@drone-01:~$ uname -a",
  "Linux drone-01 6.6.31-v8+ #1 SMP PREEMPT aarch64 GNU/Linux",
  "pi@drone-01:~$ uptime",
  " 14:02:11 up 3 days,  4:12,  1 user,  load average: 0.42, 0.38, 0.35",
  "pi@drone-01:~$ ",
];

function TerminalView({ deviceId, tabId, connection }: { deviceId: string; tabId: string; connection: ConnectionParams }) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    return attachTerminal(deviceId, tabId, connection, containerRef.current);
  }, [deviceId, tabId, connection]);

  return (
    <div className="h-full w-full bg-[#0a0c11] p-2">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}

export function TerminalScreen() {
  const device = useDevice();
  const connection = useDeviceConnection();
  const tabs = useTerminalTabsStore((s) => s.tabsByDevice[device.id]);
  const activeId = useTerminalTabsStore((s) => s.activeByDevice[device.id]);
  const active = tabs?.find((t) => t.id === activeId);

  // Open one session the first time this device's terminal is visited.
  useEffect(() => {
    if (connection && useTerminalTabsStore.getState().tabsByDevice[device.id] === undefined) {
      addTerminalTab(device.id);
    }
  }, [connection, device.id]);

  return (
    <div className="flex h-full flex-col">
      {connection && (
        <div className="flex items-center gap-1 border-b border-border-subtle bg-bg-surface px-2 py-1.5">
          {tabs?.map((t) => (
            <div
              key={t.id}
              className={cn(
                "flex items-center gap-2 rounded-t-md border-b-2 px-2.5 py-1 text-[12px]",
                activeId === t.id
                  ? "border-accent text-text-primary"
                  : "border-transparent text-text-tertiary hover:text-text-secondary",
              )}
            >
              <button onClick={() => selectTerminalTab(device.id, t.id)}>
                {t.title}
                {t.status !== "open" && <span className="ml-1 text-text-tertiary">({t.status})</span>}
              </button>
              <button
                onClick={() => closeTerminalTab(device.id, t.id)}
                title="Close session"
                className="opacity-60 hover:opacity-100"
              >
                <X size={11} />
              </button>
            </div>
          ))}
          <Button variant="ghost" size="sm" icon={<Plus size={13} />} title="New session" onClick={() => addTerminalTab(device.id)} />
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {connection ? (
          <div className="min-w-0 flex-1">
            {active ? (
              <TerminalView key={active.id} deviceId={device.id} tabId={active.id} connection={connection} />
            ) : (
              <div className="flex h-full items-center justify-center bg-[#0a0c11] text-[12px] text-text-tertiary">
                No open session — press + to start one.
              </div>
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-auto bg-[#0a0c11] p-3 font-mono text-[12.5px] leading-relaxed text-[#c9d1d9]">
            {MOCK_OUTPUT.map((line, i) => (
              <div key={i} className="whitespace-pre-wrap">
                {line}
              </div>
            ))}
            <span className="inline-block h-[14px] w-[7px] animate-pulse bg-[#c9d1d9] align-middle" />
          </div>
        )}

        <aside className="w-56 shrink-0 border-l border-border-subtle bg-bg-surface p-2">
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-tertiary">
            Quick commands
          </div>
          <div className="space-y-1">
            {quickCommands.map((qc) => (
              <button
                key={qc.id}
                disabled={!connection || active?.status !== "open"}
                onClick={() => active && sendTerminalCommand(active.id, qc.command)}
                title={connection ? qc.command : "Connect a real device to run commands"}
                className="block w-full rounded-md px-2 py-1.5 text-left text-[12px] text-text-secondary hover:bg-bg-hover hover:text-text-primary disabled:opacity-40 disabled:pointer-events-none"
              >
                {qc.label}
              </button>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
