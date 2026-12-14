"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/data/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/lib/format";
import { UNNAMED_FORM, type ReceivedForm } from "@/lib/domain/website-forms";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import {
  createFormsSecretAction,
  disconnectFormsAction,
  revealFormsSecretAction,
  setLeadFormAction,
  switchFormsToServer,
} from "@/server/submissions/connection-actions";

async function copyText(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(`${label} copied.`);
  } catch {
    toast.error("The browser did not allow copying. Select the text and copy it.");
  }
}

const withForm = (base: string, name: string) => (name ? `${base}?form=${encodeURIComponent(name)}` : base);

export function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const copy = () => copyText(value, label);
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink">{label}</span>
      <div className="flex gap-2">
        <Input
          readOnly
          value={value}
          aria-label={label}
          spellCheck={false}
          className={cn("font-mono text-[13px]", secret && "tracking-tight")}
          onFocus={(event) => event.currentTarget.select()}
        />
        <Button type="button" variant="outline" onClick={copy}>
          Copy
        </Button>
      </div>
    </div>
  );
}

/** A block of code to paste somewhere else, with a button that copies all of it. */
export function CopyCode({ label, code }: { label: string; code: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-medium text-ink">{label}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => copyText(code, label)}>
          Copy
        </Button>
      </div>
      <pre className="max-h-[420px] overflow-auto rounded-lg bg-muted px-4 py-3 font-mono text-xs leading-5 text-ink">{code}</pre>
    </div>
  );
}

/** The webhook address for one form: the form's name goes in ?form=, as Fluent Forms does not send it. */
export function WebhookAddress({ base }: { base: string }) {
  const [formName, setFormName] = useState("");
  const address = withForm(base, formName.trim());
  return (
    <div className="flex flex-col gap-4">
      <label className="flex max-w-sm flex-col gap-1.5">
        <span className="text-[13px] font-medium text-ink">Form name (optional)</span>
        <Input value={formName} onChange={(event) => setFormName(event.target.value)} placeholder="e.g. Contact Us Form" />
        <span className="text-xs text-ink-quiet">Shown on Submissions and Leads. Without it, forms are named from what they send.</span>
      </label>
      <CopyField label="Webhook address" value={address} />
    </div>
  );
}

/** Switches a form between lead form and not. Saved at once; entries already received stay as they are. */
function LeadFormSwitch({ name, on }: { name: string; on: boolean }) {
  const router = useRouter();
  const [checked, setChecked] = useState(on);
  const [pending, startTransition] = useTransition();
  const change = (next: boolean) => {
    setChecked(next);
    startTransition(async () => {
      let result: Awaited<ReturnType<typeof setLeadFormAction>>;
      try {
        result = await setLeadFormAction(name, next);
      } catch {
        result = { ok: false, error: "The change could not be saved. Check your connection and try again." };
      }
      if (!result.ok) {
        setChecked(!next);
        toast.error(result.error);
        return;
      }
      toast.success(
        next ? `New entries from ${name} will go to Leads › First Contact (within a few seconds).` : `${name} is no longer a lead form.`,
      );
      router.refresh();
    });
  };
  return (
    <Switch
      checked={checked}
      disabled={pending}
      onCheckedChange={change}
      aria-label={`${name} is a lead form`}
    />
  );
}

/**
 * Every form the dashboard has received, each with its own address to copy
 * and a switch that makes it a lead form, so all of them can be checked or
 * updated after a new secret.
 */
export function ReceivedForms({ forms }: { forms: ReceivedForm[] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Form</TableHead>
          <TableHead>Lead form</TableHead>
          <TableHead className="text-right">Entries</TableHead>
          <TableHead>Last entry</TableHead>
          <TableHead className="w-0">
            <span className="sr-only">Webhook address</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {forms.map((form) => {
          const unnamed = form.name === UNNAMED_FORM;
          return (
            <TableRow key={form.name}>
              <TableCell className="font-medium text-ink">
                {form.name}
                {unnamed ? <span className="block text-xs font-normal text-ink-quiet">Sent no name: type one above for its address</span> : null}
                {form.lastAt ? null : <span className="block text-xs font-normal text-ink-quiet">No entry yet</span>}
              </TableCell>
              <TableCell>{unnamed ? <span className="text-ink-quiet">—</span> : <LeadFormSwitch key={`${form.name}:${form.leadForm}`} name={form.name} on={form.leadForm} />}</TableCell>
              <TableCell className="text-right tabular-nums">{form.entries.toLocaleString("en-US")}</TableCell>
              <TableCell>{form.lastAt ? formatDate(form.lastAt) : "—"}</TableCell>
              <TableCell>
                {form.address ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => copyText(form.address!, `${form.name}'s address`)}
                    aria-label={`Copy the webhook address for ${form.name}`}
                  >
                    Copy address
                  </Button>
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** Marks a form as a lead form before it has sent anything, by the name it will arrive with. */
export function AddLeadForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, startTransition] = useTransition();
  const add = () =>
    startTransition(async () => {
      const result = await setLeadFormAction(name, true);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`New entries from ${name.trim()} will go to Leads › First Contact.`);
      setName("");
      router.refresh();
    });
  return (
    <form
      className="flex max-w-xl flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim()) add();
      }}
    >
      <label htmlFor="add-lead-form" className="text-[13px] font-medium text-ink">
        Mark a form that has not sent anything yet
      </label>
      <div className="flex gap-2">
        <Input id="add-lead-form" value={name} onChange={(event) => setName(event.target.value)} placeholder="Form name, e.g. Free Audit Form" />
        <Button type="submit" variant="outline" disabled={pending || !name.trim()}>
          Mark as lead form
        </Button>
      </div>
      <span className="text-xs text-ink-quiet">
        Use the form&rsquo;s name exactly as Elementor (Form Name) or the ?form= address sends it. Capitals and extra spaces do not matter.
      </span>
    </form>
  );
}

/**
 * Creates a new secret (the old one stops working at once) and, for a secret
 * created here, shows it again so it can go into each form's webhook.
 */
export function FormsSecret({ dashboardSecret, active }: { dashboardSecret: boolean; active: boolean }) {
  const router = useRouter();
  const [secret, setSecret] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const create = () =>
    startTransition(async () => {
      const result = await createFormsSecretAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSecret(result.secret);
      toast.success("New secret created. Paste it into every form's webhook.");
      router.refresh();
    });

  const reveal = () =>
    startTransition(async () => {
      const result = await revealFormsSecretAction();
      if (!result.ok) toast.error(result.error);
      else setSecret(result.secret);
    });

  return (
    <div className="flex flex-col gap-4">
      {secret ? <CopyField label="Webhook secret" value={secret} secret /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => (active ? setConfirming(true) : create())} disabled={pending}>
          {pending ? "Working…" : active ? "Create a new secret" : "Create a secret and connect"}
        </Button>
        {dashboardSecret && !secret ? (
          <Button variant="outline" onClick={reveal} disabled={pending}>
            Show secret
          </Button>
        ) : null}
        {secret ? (
          <Button variant="ghost" className="text-ink-quiet" onClick={() => setSecret(null)}>
            Hide secret
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Create a new secret?"
        description="The current secret stops working now. Forms sent from the website are refused until the new secret is pasted into each form's webhook in Fluent Forms."
        confirmLabel="Create secret"
        onConfirm={create}
      />
    </div>
  );
}

export function DisconnectForms({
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
      const result = await disconnectFormsAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Website forms are disconnected.");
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
        aria-label="Disconnect website forms"
      >
        {pending ? "Disconnecting…" : label}
      </Button>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Disconnect website forms?"
        description="The dashboard refuses forms from the website until an admin connects them again, so new forms do not reach Submissions or Leads. Fluent Forms still keeps every entry on the website."
        confirmLabel="Disconnect"
        onConfirm={disconnect}
      />
    </>
  );
}

export function SwitchFormsToServer() {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, startTransition] = useTransition();

  const switchBack = () =>
    startTransition(async () => {
      const result = await switchFormsToServer();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Website forms now use the secret from the server settings.");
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
        description="Forms must send the secret in the server settings (FLUENT_FORMS_WEBHOOK_SECRET) again. A secret created here is deleted and stops working."
        confirmLabel="Switch"
        onConfirm={switchBack}
      />
    </>
  );
}
