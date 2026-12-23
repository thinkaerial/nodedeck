import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Copy, Loader2 } from "lucide-react";
import { Card, CardHeader } from "../../components/ui/Card";
import { Button } from "../../components/ui/Button";
import { checkForUpdate, type UpdateResult } from "../../lib/updates";

/** Manual update check — contacts GitHub only when the button is pressed. */
export function UpdatesCard() {
  const [version, setVersion] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<UpdateResult | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    getVersion().then(setVersion).catch(() => {});
  }, []);

  async function check() {
    if (!version) return;
    setChecking(true);
    setResult(null);
    setError("");
    setCopied(false);
    try {
      setResult(await checkForUpdate(version));
    } catch (e) {
      setError(`Couldn't check for updates: ${String(e)}`);
    } finally {
      setChecking(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Updates"
        subtitle={version ? `Installed version ${version}` : undefined}
        action={
          <Button
            size="sm"
            variant="secondary"
            disabled={!version || checking}
            icon={checking ? <Loader2 size={13} className="animate-spin" /> : undefined}
            onClick={() => void check()}
          >
            Check for updates
          </Button>
        }
      />
      <div className="px-3 py-2.5 text-[12px] text-text-secondary">
        {error && <span className="text-status-error">{error}</span>}
        {!error && !result && "NodeDeck only contacts GitHub when you press the button."}
        {result?.kind === "latest" && "You're on the latest version."}
        {result?.kind === "none" && "No published release found."}
        {result?.kind === "available" && (
          <div className="space-y-1.5">
            <div className="text-text-primary">Version {result.version} is available. Open this link in your browser:</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 select-all truncate rounded bg-bg-surface-2 px-2 py-1 font-mono text-[11px]">{result.url}</code>
              <Button
                size="sm"
                variant="ghost"
                icon={<Copy size={12} />}
                onClick={() => navigator.clipboard.writeText(result.url).then(() => setCopied(true))}
              >
                {copied ? "Copied" : "Copy"}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
