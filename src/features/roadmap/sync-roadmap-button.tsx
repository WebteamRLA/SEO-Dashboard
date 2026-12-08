"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { syncRoadmap } from "@/server/teamwork/roadmap-actions";

/** Reads the roadmap from Teamwork now instead of waiting up to a minute for the cache. */
export function SyncRoadmapButton({ syncedAt }: { syncedAt?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const sync = () =>
    startTransition(async () => {
      const result = await syncRoadmap();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("The roadmap is up to date with Teamwork.");
      router.refresh();
    });

  return (
    <div className="flex items-center gap-2.5">
      {syncedAt ? (
        <span className="hidden text-xs text-ink-quiet sm:inline">Synced {formatDateTime(syncedAt)}</span>
      ) : null}
      <Button variant="outline" size="sm" onClick={sync} disabled={pending}>
        <RefreshCw className={pending ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden />
        {pending ? "Syncing…" : "Sync with Teamwork"}
      </Button>
    </div>
  );
}
