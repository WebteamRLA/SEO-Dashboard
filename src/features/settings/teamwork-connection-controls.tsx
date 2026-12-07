"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TeamworkProject } from "@/lib/domain/teamwork-site";
import { cn } from "@/lib/utils";
import {
  chooseTeamworkProjectsAction,
  connectTeamwork,
  disconnectTeamworkAction,
  switchTeamworkToServer,
} from "@/server/teamwork/connection-actions";

/** A Teamwork address and API key, checked with Teamwork before anything is saved. */
export function TeamworkConnectForm({ site: initialSite, reconnect }: { site: string; reconnect: boolean }) {
  const router = useRouter();
  const [site, setSite] = useState(initialSite);
  const [apiKey, setApiKey] = useState("");
  const [pending, startTransition] = useTransition();

  const connect = () =>
    startTransition(async () => {
      const result = await connectTeamwork(site, apiKey);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setApiKey("");
      if (result.needsProjects) toast.info("Teamwork is connected. Choose the SEO and Pipeline projects below.");
      else toast.success("Teamwork is connected.");
      router.refresh();
    });

  return (
    <form
      className="flex flex-col gap-4"
      autoComplete="off"
      onSubmit={(event) => {
        event.preventDefault();
        if (site.trim() && apiKey.trim()) connect();
      }}
    >
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={pending}>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink">Teamwork address</span>
          <Input
            name="teamwork-site"
            value={site}
            onChange={(event) => setSite(event.target.value)}
            placeholder="yourcompany.teamwork.com"
            spellCheck={false}
            autoCapitalize="off"
            required
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-medium text-ink">API key</span>
          <Input
            name="teamwork-api-key"
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="Paste the key from Teamwork"
            autoComplete="new-password"
            spellCheck={false}
            required
          />
        </label>
      </fieldset>
      <div>
        <Button type="submit" disabled={pending || !site.trim() || !apiKey.trim()}>
          {pending ? "Checking with Teamwork…" : reconnect ? "Connect this account instead" : "Connect Teamwork"}
        </Button>
      </div>
    </form>
  );
}

const SELECT =
  "h-9 w-full rounded-lg border border-input bg-card px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50";

/** The SEO project (Work tracker) and Pipeline project (Leads board) from the connected site's projects. */
export function TeamworkProjectChooser({
  projects,
  seo,
  pipeline,
}: {
  projects: TeamworkProject[];
  seo: string | null;
  pipeline: string | null;
}) {
  const router = useRouter();
  const [seoId, setSeoId] = useState(seo ?? "");
  const [pipelineId, setPipelineId] = useState(pipeline ?? "");
  const [pending, startTransition] = useTransition();
  const unchanged = seoId === seo && pipelineId === pipeline;

  const save = () =>
    startTransition(async () => {
      const result = await chooseTeamworkProjectsAction(seoId, pipelineId);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("The Teamwork projects are saved.");
      router.refresh();
    });

  const picker = (label: string, help: string, value: string, onChange: (id: string) => void) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink">{label}</span>
      <select className={cn(SELECT, !value && "text-muted-foreground")} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="" disabled>
          Choose a project
        </option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.name}
          </option>
        ))}
      </select>
      <span className="text-xs text-ink-quiet">{help}</span>
    </label>
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (seoId && pipelineId) save();
      }}
    >
      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={pending}>
        {picker("SEO project", "Its tasks fill the Work tracker.", seoId, setSeoId)}
        {picker("Pipeline project", "Every lead gets a card on its board.", pipelineId, setPipelineId)}
      </fieldset>
      <div>
        <Button type="submit" disabled={pending || !seoId || !pipelineId || unchanged}>
          {pending ? "Saving…" : "Save projects"}
        </Button>
      </div>
    </form>
  );
}

export function DisconnectTeamwork({
  label = "Disconnect",
  size = "sm",
  variant = "ghost",
}: {
  label?: string;
  size?: "sm" | "default";
  variant?: "ghost" | "destructive";
}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const disconnect = () =>
    startTransition(async () => {
      const result = await disconnectTeamworkAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Teamwork is disconnected.");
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
        aria-label="Disconnect Teamwork"
      >
        {pending ? "Disconnecting…" : label}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Disconnect Teamwork?"
        description="The Work tracker stops showing Teamwork tasks, and new leads get no Pipeline card until an admin connects Teamwork again. A key saved here is deleted from the dashboard. Nothing in Teamwork itself changes."
        confirmLabel="Disconnect"
        onConfirm={disconnect}
      />
    </>
  );
}

export function SwitchTeamworkToServer() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const switchBack = () =>
    startTransition(async () => {
      const result = await switchTeamworkToServer();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Teamwork now uses the site and key from the server settings.");
      router.refresh();
    });

  return (
    <>
      <Button variant="outline" onClick={() => setConfirming(true)} disabled={pending}>
        {pending ? "Switching…" : "Use the server settings"}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Use the server settings?"
        description="Teamwork goes back to the site, API key and projects in the server settings. A key saved here is deleted from the dashboard."
        confirmLabel="Switch"
        onConfirm={switchBack}
      />
    </>
  );
}
