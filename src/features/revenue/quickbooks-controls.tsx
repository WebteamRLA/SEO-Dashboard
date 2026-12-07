"use client";

import { useEffect, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { Button } from "@/components/ui/button";
import { disconnectQuickBooks } from "@/server/quickbooks/actions";

/** What happened at Intuit, in words. The callback only puts one of these keys in the address. */
const OUTCOMES: Record<string, { tone: "success" | "error"; text: string }> = {
  connected: { tone: "success", text: "QuickBooks is connected. Revenue now comes from your books." },
  refused: { tone: "error", text: "QuickBooks access was not approved, so nothing was connected." },
  expired: { tone: "error", text: "That QuickBooks sign-in took too long or came from another window. Try Connect QuickBooks again." },
  failed: { tone: "error", text: "QuickBooks could not be connected. Try again; if it keeps failing, check the Intuit app's keys and redirect address." },
  "admins-only": { tone: "error", text: "Only admins can connect QuickBooks." },
  "not-configured": { tone: "error", text: "QuickBooks keys are missing from the dashboard's settings." },
};

/** Shows the outcome of connecting once, then takes it out of the address. */
export function QuickBooksOutcome() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const outcome = searchParams.get("quickbooks");

  useEffect(() => {
    if (!outcome) return;
    const message = OUTCOMES[outcome];
    if (message) (message.tone === "success" ? toast.success : toast.error)(message.text);
    const params = new URLSearchParams(searchParams);
    params.delete("quickbooks");
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  }, [outcome, pathname, router, searchParams]);

  return null;
}

export function DisconnectQuickBooks({
  label = "Disconnect",
  size = "sm",
  variant = "outline",
  className,
}: {
  label?: string;
  size?: "sm" | "lg";
  variant?: "outline" | "destructive";
  className?: string;
} = {}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const disconnect = () =>
    startTransition(async () => {
      const result = await disconnectQuickBooks();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      if (result.revoked) toast.success("QuickBooks is disconnected and Intuit has cancelled the dashboard's access.");
      else
        toast.warning(
          "QuickBooks is disconnected here, but Intuit did not confirm the cancellation (it may already be cancelled). If the dashboard still appears in QuickBooks' connected apps, remove it there.",
        );
      router.refresh();
    });

  return (
    <>
      <Button variant={variant} size={size} className={className} onClick={() => setConfirming(true)} disabled={pending}>
        {pending ? "Disconnecting…" : label}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Disconnect QuickBooks?"
        description="The dashboard stops reading your books and Intuit is told to cancel its access. Revenue goes back to empty until an admin connects QuickBooks again."
        confirmLabel="Disconnect"
        onConfirm={disconnect}
      />
    </>
  );
}
