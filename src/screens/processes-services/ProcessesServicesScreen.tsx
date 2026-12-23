import { useEffect, useState } from "react";
import { XCircle, RotateCw, Square, Play, RefreshCw, Loader2 } from "lucide-react";
import { processes as mockProcesses, services as mockServices } from "../../mocks/data";
import { Card, CardHeader } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { EmptyState } from "../../components/ui/EmptyState";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { cn } from "../../lib/cn";
import { useDeviceConnection } from "../../lib/useDevice";
import { execCommand } from "../../ipc/ssh";
import type { ProcessRow, ServiceRow } from "../../mocks/types";
import { PROCESS_COMMAND, SERVICE_COMMAND, SERVICE_NAME, parsePs, parseServices } from "../../lib/remoteParsers";

type ServiceAction = "start" | "restart" | "stop";

/** A command awaiting confirmation. */
interface PendingAction {
  title: string;
  confirmLabel: string;
  command: string;
}

export function ProcessesServicesScreen() {
  const [tab, setTab] = useState<"processes" | "services">("processes");
  const connection = useDeviceConnection();
  const [processes, setProcesses] = useState<ProcessRow[]>([]);
  const [services, setServices] = useState<ServiceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [acting, setActing] = useState(false);
  const [actionResult, setActionResult] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!connection) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    const command = tab === "processes" ? PROCESS_COMMAND : SERVICE_COMMAND;
    execCommand(connection, command)
      .then((res) => {
        if (cancelled) return;
        if (!res.stdout.trim() && res.stderr.trim()) setError(res.stderr.trim());
        if (tab === "processes") setProcesses(parsePs(res.stdout));
        else setServices(parseServices(res.stdout));
      })
      .catch((e) => !cancelled && setError(String(e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [connection, tab, reloads]);

  async function runAction(action: PendingAction) {
    if (!connection) return;
    setActing(true);
    setActionResult(null);
    try {
      const res = await execCommand(connection, action.command);
      setActionResult(
        res.exit_code === 0
          ? { ok: true, text: `${action.title}: done` }
          : { ok: false, text: `${action.title} failed: ${res.stderr.trim() || `exit code ${res.exit_code}`}` },
      );
    } catch (e) {
      setActionResult({ ok: false, text: `${action.title} failed: ${String(e)}` });
    } finally {
      setActing(false);
      setReloads((n) => n + 1);
    }
  }

  function confirmKill(process: ProcessRow) {
    // Never signal init or anything that didn't parse as a real PID.
    if (!Number.isInteger(process.pid) || process.pid <= 1) return;
    setPending({
      title: `Kill ${process.name} (PID ${process.pid})`,
      confirmLabel: "Kill",
      command: `kill ${process.pid} 2>/dev/null || sudo -n kill ${process.pid}`,
    });
  }

  function confirmService(action: ServiceAction, name: string) {
    if (!SERVICE_NAME.test(name)) return;
    const verb = action[0].toUpperCase() + action.slice(1);
    setPending({
      title: `${verb} ${name}`,
      confirmLabel: verb,
      command: `sudo -n systemctl ${action} ${name}`,
    });
  }

  const rows = connection ? { processes, services } : { processes: mockProcesses, services: mockServices };
  const actionsDisabled = !connection || acting;

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div className="flex gap-1">
        {(["processes", "services"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={cn(
              "rounded-md px-3 py-1.5 text-[12px] font-medium capitalize",
              tab === t ? "bg-accent-soft text-accent" : "text-text-secondary hover:bg-bg-hover",
            )}
          >
            {t}
          </button>
        ))}
        {connection && <Badge variant="accent" className="ml-1 self-center">live via SSH</Badge>}
        {connection && (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            icon={<RefreshCw size={12} />}
            disabled={loading || acting}
            onClick={() => setReloads((n) => n + 1)}
          >
            Refresh
          </Button>
        )}
      </div>

      {actionResult && (
        <div className={cn("text-[12px]", actionResult.ok ? "text-status-online" : "text-status-error")}>{actionResult.text}</div>
      )}

      {tab === "processes" ? (
        <Card>
          <CardHeader title="Processes" subtitle={connection ? "Top 100 by CPU" : `${rows.processes.length} running`} />
          {loading && (
            <div className="flex items-center gap-2 px-3 py-3 text-[12px] text-text-tertiary">
              <Loader2 size={13} className="animate-spin" /> Running ps over SSH…
            </div>
          )}
          {error && <div className="px-3 py-3 text-[12px] text-status-error">{error}</div>}
          {!loading && !error && rows.processes.length === 0 && connection && (
            <EmptyState title="No process data yet" />
          )}
          {!loading && rows.processes.length > 0 && (
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-border-subtle text-left text-[11px] uppercase tracking-wide text-text-tertiary">
                  <th className="px-3 py-2 font-medium">PID</th>
                  <th className="px-3 py-2 font-medium">Name</th>
                  <th className="px-3 py-2 font-medium">User</th>
                  <th className="px-3 py-2 font-medium">CPU %</th>
                  <th className="px-3 py-2 font-medium">RAM</th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.processes.map((p) => (
                  <tr key={p.pid} className="border-b border-border-subtle last:border-0 hover:bg-bg-hover">
                    <td className="px-3 py-2 font-mono text-[12px] text-text-tertiary">{p.pid}</td>
                    <td className="px-3 py-2 font-mono text-[12px] text-text-primary">{p.name}</td>
                    <td className="px-3 py-2 text-text-secondary">{p.user}</td>
                    <td className="px-3 py-2 text-text-secondary">{p.cpuPct.toFixed(1)}</td>
                    <td className="px-3 py-2 text-text-secondary">{p.ramMb} MB</td>
                    <td className="px-3 py-2 text-right">
                      <Button size="sm" variant="danger" icon={<XCircle size={12} />} disabled={actionsDisabled} onClick={() => confirmKill(p)}>
                        Kill
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      ) : (
        <Card>
          <CardHeader title="systemd services" subtitle={connection ? "Running state, and whether each unit starts at boot" : undefined} />
          {loading && (
            <div className="flex items-center gap-2 px-3 py-3 text-[12px] text-text-tertiary">
              <Loader2 size={13} className="animate-spin" /> Querying systemd over SSH…
            </div>
          )}
          {error && <div className="px-3 py-3 text-[12px] text-status-error">{error}</div>}
          {!loading && !error && rows.services.length === 0 && connection && (
            <EmptyState title="No services returned" />
          )}
          <div className="divide-y divide-border-subtle">
            {!loading &&
              rows.services.map((s) => (
                <div key={s.name} className="flex items-center gap-3 px-3 py-2.5 text-[13px]">
                  <span className="flex-1 font-mono text-[12px] text-text-primary">{s.name}</span>
                  <Badge variant={s.status === "active" ? "success" : s.status === "failed" ? "error" : "neutral"}>
                    {s.status}
                  </Badge>
                  {(s.boot ?? (s.enabled ? undefined : "disabled")) && (
                    <span title="At boot">
                      <Badge variant={s.boot === "enabled" ? "accent" : "neutral"}>{s.boot ?? "disabled"}</Badge>
                    </span>
                  )}
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" icon={<Play size={12} />} title="Start" disabled={actionsDisabled || s.status === "active" || !SERVICE_NAME.test(s.name)} onClick={() => confirmService("start", s.name)} />
                    <Button size="sm" variant="ghost" icon={<RotateCw size={12} />} title="Restart" disabled={actionsDisabled || !SERVICE_NAME.test(s.name)} onClick={() => confirmService("restart", s.name)} />
                    <Button size="sm" variant="ghost" icon={<Square size={12} />} title="Stop" disabled={actionsDisabled || s.status !== "active" || !SERVICE_NAME.test(s.name)} onClick={() => confirmService("stop", s.name)} />
                  </div>
                </div>
              ))}
          </div>
        </Card>
      )}

      {pending && (
        <ConfirmModal
          title={`${pending.title}?`}
          confirmLabel={pending.confirmLabel}
          onClose={() => setPending(null)}
          onConfirm={() => runAction(pending)}
        >
          Runs <code className="rounded bg-bg-surface-2 px-1">{pending.command}</code> on the device.
        </ConfirmModal>
      )}
    </div>
  );
}
