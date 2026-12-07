"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { Button } from "@/components/ui/button";
import { GOOGLE_SOURCES, type GoogleSourceId, type GoogleTarget } from "@/lib/domain/google-sources";
import { cn } from "@/lib/utils";
import { chooseGoogleTarget, disconnectGoogleSource, switchGoogleSourceToServer } from "@/server/google/actions";

/** What happened at Google, in words. The callback only puts one of these keys in the address. */
function outcomeMessage(source: GoogleSourceId, outcome: string): { tone: "success" | "error" | "info"; text: string } | null {
  const { short, target } = GOOGLE_SOURCES[source];
  const messages: Record<string, { tone: "success" | "error" | "info"; text: string }> = {
    connected: { tone: "success", text: `${short} is connected and now uses this Google account.` },
    choose: { tone: "info", text: `The Google account is connected. Choose which ${target.one} the dashboard shows.` },
    "nothing-to-choose": { tone: "error", text: `The Google account is connected, but it has no ${short} ${target.many}. Use another account.` },
    refused: { tone: "error", text: `${short} access was not approved, so nothing changed.` },
    "scope-missing": { tone: "error", text: `${short} access was unticked on Google's screen, so nothing was connected. Try again and leave it ticked.` },
    expired: { tone: "error", text: "That Google sign-in took too long or came from another window. Try again." },
    failed: { tone: "error", text: `${short} could not be connected. Try again; if it keeps failing, check the Google OAuth client's redirect addresses.` },
    "admins-only": { tone: "error", text: `Only admins can connect ${short}.` },
    "not-configured": { tone: "error", text: "Google sign-in keys are missing from the dashboard's settings." },
  };
  return messages[outcome] ?? null;
}

/** Shows the outcome of connecting once, then takes it out of the address. */
export function GoogleConnectionOutcome({ source }: { source: GoogleSourceId }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const outcome = searchParams.get("google");

  useEffect(() => {
    if (!outcome) return;
    const message = outcomeMessage(source, outcome);
    if (message) (message.tone === "success" ? toast.success : message.tone === "info" ? toast.info : toast.error)(message.text);
    const params = new URLSearchParams(searchParams);
    params.delete("google");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  }, [outcome, pathname, router, searchParams, source]);

  return null;
}

function revokedMessage(revoked: boolean | null, done: string): void {
  if (revoked === false) {
    toast.warning(
      `${done} Google did not confirm cancelling the account's access (it may already be cancelled). To be sure, remove the dashboard under "Third-party apps" in that Google account.`,
    );
  } else toast.success(revoked ? `${done} Google has cancelled the account's access.` : done);
}

export function DisconnectGoogleSource({
  source,
  label = "Disconnect",
  size = "sm",
  variant = "ghost",
}: {
  source: GoogleSourceId;
  label?: string;
  size?: "sm" | "default";
  variant?: "ghost" | "destructive";
}) {
  const { name, short, usedBy } = GOOGLE_SOURCES[source];
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const disconnect = () =>
    startTransition(async () => {
      const result = await disconnectGoogleSource(source);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      revokedMessage(result.revoked, `${short} is disconnected.`);
      router.refresh();
    });

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={cn(variant === "ghost" && "text-ink-quiet")}
        onClick={() => setConfirming(true)}
        disabled={pending}
        aria-label={`Disconnect ${name}`}
      >
        {pending ? "Disconnecting…" : label}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Disconnect ${short}?`}
        description={`${usedBy[0]!.toUpperCase()}${usedBy.slice(1)} stop showing ${short} data until an admin connects it again. A connected Google account's access is cancelled at Google. Nothing in ${short} itself changes.`}
        confirmLabel="Disconnect"
        onConfirm={disconnect}
      />
    </>
  );
}

export function SwitchToServerSettings({ source }: { source: GoogleSourceId }) {
  const { short } = GOOGLE_SOURCES[source];
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const switchBack = () =>
    startTransition(async () => {
      const result = await switchGoogleSourceToServer(source);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      revokedMessage(result.revoked, `${short} now uses the service account from the server settings.`);
      router.refresh();
    });

  return (
    <>
      <Button variant="outline" onClick={() => setConfirming(true)} disabled={pending}>
        {pending ? "Switching…" : "Use the server's service account"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Use the server's service account?"
        description={`${short} goes back to the service account in the server settings. A connected Google account is forgotten and its access cancelled at Google.`}
        confirmLabel="Switch"
        onConfirm={switchBack}
      />
    </>
  );
}

export function TargetChooser({
  source,
  targets,
  current,
  canEdit,
}: {
  source: GoogleSourceId;
  targets: GoogleTarget[];
  current: string | null;
  canEdit: boolean;
}) {
  const { short, target } = GOOGLE_SOURCES[source];
  const router = useRouter();
  const [chosen, setChosen] = useState(current ?? (targets.length === 1 ? targets[0]!.id : ""));
  const [pending, startTransition] = useTransition();

  const save = () =>
    startTransition(async () => {
      const result = await chooseGoogleTarget(source, chosen);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const name = targets.find((entry) => entry.id === chosen)?.name ?? chosen;
      toast.success(`${short} now shows ${name}.`);
      router.refresh();
    });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen) save();
      }}
    >
      <fieldset className="flex flex-col gap-2" disabled={!canEdit || pending}>
        <legend className="sr-only">{`${short} ${target.one}`}</legend>
        {targets.map((entry) => (
          <label
            key={entry.id}
            className={cn(
              "flex cursor-pointer items-center gap-3 rounded-lg border px-4 py-3 has-[:disabled]:cursor-default",
              chosen === entry.id ? "border-primary bg-[#f5f9ff]" : "border-border hover:bg-[#f9fafb]",
            )}
          >
            <input
              type="radio"
              name="target"
              value={entry.id}
              checked={chosen === entry.id}
              onChange={() => setChosen(entry.id)}
              className="size-4 accent-primary"
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium text-ink">{entry.name}</span>
              <span className="text-xs text-ink-quiet">{entry.detail}</span>
            </span>
            {current === entry.id ? <span className="shrink-0 text-xs font-medium text-ink-quiet">Shown now</span> : null}
          </label>
        ))}
      </fieldset>
      {canEdit ? (
        <div>
          <Button type="submit" disabled={pending || !chosen || chosen === current}>
            {pending ? "Saving…" : `Show this ${target.one}`}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
