import { useEffect, useState } from "react";
import { Plus, Copy, Ban, Lock, Loader2, Trash2, RefreshCw } from "lucide-react";
import { Card, CardHeader } from "../../components/ui/Card";
import { Badge } from "../../components/ui/Badge";
import { Button } from "../../components/ui/Button";
import { CreateShareModal } from "../../components/shares/CreateShareModal";
import { EmptyState } from "../../components/ui/EmptyState";
import { ConfirmModal } from "../../components/ui/ConfirmModal";
import * as sharing from "../../ipc/sharing";
import type { ShareRecord } from "../../ipc/sharing";

export function SharesScreen() {
  const [shares, setShares] = useState<ShareRecord[]>([]);
  // undefined while resolving, null when there is no LAN address.
  const [baseUrl, setBaseUrl] = useState<string | null | undefined>(undefined);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState<ShareRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);

  function refresh() {
    setError("");
    sharing
      .listShares()
      .then(setShares)
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
    sharing
      .lanBaseUrl()
      .then(setBaseUrl)
      .catch(() => setBaseUrl(null));
  }

  useEffect(refresh, []);

  function act(action: Promise<void>) {
    action.then(refresh).catch((e) => setError(String(e)));
  }

  const now = Date.now() / 1000;

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-[14px] font-semibold">Public shares</h1>
        <div className="flex gap-1.5">
          <Button variant="ghost" size="sm" icon={<RefreshCw size={13} />} onClick={refresh}>
            Refresh
          </Button>
          <Button variant="primary" size="sm" icon={<Plus size={13} />} onClick={() => setShowCreate(true)}>
            Create share
          </Button>
        </div>
      </div>

      <div className="rounded-md border border-status-warning/30 bg-status-warning/10 px-3 py-2 text-[11px] text-status-warning">
        Links are reachable by any device on your local network (LAN) while NodeDeck is running. Access from <em>outside</em> your LAN needs a tunnel/relay service, which isn't
        set up yet — that's an infrastructure/cost decision, not just code (see spec section 7).
      </div>

      {error && <div className="text-[12px] text-status-error">{error}</div>}

      <Card>
        <CardHeader
          title="Active links"
          subtitle="Files on this Mac and files shared from a device (select one in its Files tab)"
        />
        {loading ? (
          <div className="flex items-center gap-2 px-3 py-4 text-[12px] text-text-tertiary">
            <Loader2 size={13} className="animate-spin" /> Loading…
          </div>
        ) : shares.length === 0 ? (
          <EmptyState title="No shares yet" detail='Click "Create share" and point it at a local file.' />
        ) : (
          <div className="divide-y divide-border-subtle">
            {shares.map((s) => {
              const expired = s.expires_at != null && now > s.expires_at;
              const limitReached = s.download_limit != null && s.download_count >= s.download_limit;
              const url = baseUrl ? `${baseUrl}/s/${s.token}` : null;
              return (
                <div key={s.id} className="px-3 py-3">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-text-primary">{s.file_name}</span>
                    {s.password_protected && <Lock size={12} className="text-text-tertiary" />}
                    {s.revoked ? (
                      <Badge variant="error">revoked</Badge>
                    ) : expired ? (
                      <Badge variant="error">expired</Badge>
                    ) : limitReached ? (
                      <Badge variant="warning">limit reached</Badge>
                    ) : (
                      <Badge variant="success">active</Badge>
                    )}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <code className="flex-1 truncate rounded bg-bg-surface-2 px-2 py-1 font-mono text-[11px] text-text-secondary">
                      {url ?? (baseUrl === undefined ? "resolving LAN address…" : "No LAN address — connect to a network and refresh")}
                    </code>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Copy size={12} />}
                      disabled={!url}
                      onClick={() => url && navigator.clipboard.writeText(url)}
                    />
                    <Button
                      size="sm"
                      variant="danger"
                      icon={<Ban size={12} />}
                      disabled={s.revoked}
                      onClick={() => act(sharing.revokeShare(s.id))}
                    >
                      Revoke
                    </Button>
                    <Button size="sm" variant="ghost" icon={<Trash2 size={12} />} title="Delete share" onClick={() => setDeleting(s)} />
                  </div>
                  <div className="mt-2 flex gap-4 text-[11px] text-text-tertiary">
                    <span>
                      {s.download_count} downloads{s.download_limit ? ` / ${s.download_limit} limit` : ""}
                    </span>
                    {s.expires_at && <span>expires {new Date(s.expires_at * 1000).toLocaleString()}</span>}
                    <span>created {new Date(s.created_at * 1000).toLocaleString()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {showCreate && (
        <CreateShareModal onClose={() => setShowCreate(false)} onCreated={refresh} />
      )}
      {deleting && (
        <ConfirmModal
          title={`Delete share of ${deleting.file_name}?`}
          confirmLabel="Delete"
          onClose={() => setDeleting(null)}
          onConfirm={() => act(sharing.deleteShare(deleting.id))}
        >
          The link stops working and is removed from this list. The file itself is not touched.
        </ConfirmModal>
      )}
    </div>
  );
}
