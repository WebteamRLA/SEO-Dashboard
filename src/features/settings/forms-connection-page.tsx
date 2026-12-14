import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Panel } from "@/components/data/panel";
import { StatusBadge } from "@/components/data/status-badge";
import {
  AddLeadForm,
  CopyCode,
  CopyField,
  DisconnectForms,
  FormsSecret,
  ReceivedForms,
  SwitchFormsToServer,
  WebhookAddress,
} from "@/features/settings/forms-connection-controls";
import type { FormsSettings } from "@/lib/data/forms-connection";
import { visitSourcePlugin } from "@/lib/domain/visit-source-snippet";
import { formatDate } from "@/lib/format";
import type { StatusTone } from "@/lib/types";

function Rows({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="divide-y divide-border rounded-lg border border-border text-[13px]">
      {rows.map(([term, value]) => (
        <div key={term} className="flex flex-col gap-0.5 px-4 py-2.5 sm:flex-row sm:gap-4">
          <dt className="shrink-0 text-ink-quiet sm:w-[160px]">{term}</dt>
          <dd className="min-w-0 font-medium break-words text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The snippet that adds the secret header to Elementor's webhook, for this
 * dashboard's address only. Works as a Code Snippets snippet or a must-use plugin.
 */
function elementorPlugin(address: string): string {
  const url = new URL(address);
  return `add_filter( 'http_request_args', function ( $args, $url ) {
    if ( ! defined( 'RLA_DASHBOARD_WEBHOOK_SECRET' ) ) {
        return $args;
    }
    $parts = wp_parse_url( $url );
    if (
        ( $parts['scheme'] ?? '' ) !== 'https' ||
        ( $parts['host'] ?? '' ) !== '${url.hostname}' ||
        ( $parts['path'] ?? '' ) !== '${url.pathname}' ||
        strtoupper( $args['method'] ?? '' ) !== 'POST'
    ) {
        return $args;
    }
    if ( ! is_array( $args['headers'] ?? null ) ) {
        $args['headers'] = [];
    }
    $args['headers']['X-Webhook-Secret'] = RLA_DASHBOARD_WEBHOOK_SECRET;
    $args['redirection'] = 0;
    return $args;
}, 10, 2 );`;
}

/** What a custom HTML form's server posts: the shape src/server/submissions/custom-html.ts accepts. */
const CUSTOM_HTML_EXAMPLE = `POST <address>
Content-Type: application/json
X-Webhook-Secret: <webhook secret>

{
  "submission_id": "3f9c2b1e-8a4d-4c7e-9b1a-2d5e6f708192",
  "form_name": "Free Audit Form",
  "source": "https://rightleftagency.com/free-audit/",
  "submitted_at": "2026-12-11T09:30:00Z",
  "fields": {
    "Name": "Ada Example",
    "Email": "ada@example.com",
    "Services": ["SEO", "PPC"],
    "Message": "Hello"
  }
}`;

const code = (text: string) => <code className="rounded bg-muted px-1 font-mono text-xs">{text}</code>;

const badge = (tone: StatusTone, label: string) => <StatusBadge tone={tone} label={label} />;

/** Settings › Integrations › Website forms: the webhook address, its secret, and disconnecting. */
export function FormsConnectionPage({ settings }: { settings: FormsSettings }) {
  const { canManage, serverSecret, connection, webhookAddress, elementorAddress, customHtmlAddress, lastSubmissionAt, forms } = settings;
  const created = connection?.mode === "secret" ? connection : null;
  const off = connection?.mode === "off" ? connection : null;
  const on = Boolean(created || (!off && serverSecret));
  const last = lastSubmissionAt ? formatDate(lastSubmissionAt) : "None yet";
  const received = forms.filter((form) => form.lastAt).length;
  const leadForms = forms.filter((form) => form.leadForm).length;

  const rows: [string, ReactNode][] = off
    ? [
        ["Status", badge("neutral", "Disconnected")],
        ["Disconnected", `${formatDate(off.changedAt)} by ${off.changedBy}`],
        ["Last form received", last],
      ]
    : on
      ? [
          ["Status", badge("good", "Connected")],
          ["Secret", created ? `Created here ${formatDate(created.createdAt)} by ${created.createdBy}` : "FLUENT_FORMS_WEBHOOK_SECRET in the server settings"],
          ["Last form received", last],
        ]
      : [
          ["Status", badge("neutral", "Not connected")],
          ["Last form received", last],
        ];

  return (
    <div className="flex flex-col gap-6">
      <Link href="/settings/integrations" className="flex w-fit items-center gap-1.5 text-[13px] text-ink-quiet hover:text-ink">
        <ArrowLeft className="size-3.5" aria-hidden />
        Integration
      </Link>

      <Panel id="forms-connection" title="Website forms" description="Forms sent from the website through the Fluent Forms or Elementor webhook fill Submissions and Leads.">
        <div className="flex flex-col gap-5">
          <Rows rows={rows} />
          {canManage ? (
            (serverSecret && connection) || on ? (
              <div className="flex flex-wrap items-center gap-2">
                {serverSecret && connection ? <SwitchFormsToServer /> : null}
                {on ? <DisconnectForms variant="destructive" size="default" /> : null}
              </div>
            ) : null
          ) : (
            <p className="text-[13px] text-ink-quiet">Only admins can connect, change or disconnect the website forms.</p>
          )}
        </div>
      </Panel>

      {canManage ? (
        <Panel
          id="forms-secret"
          title="Webhook secret"
          description="Every form's webhook sends this secret, so the dashboard only accepts forms from your website."
        >
          <div className="flex flex-col gap-4">
            <FormsSecret dashboardSecret={Boolean(created)} active={on} />
            <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
              <li>
                <strong className="font-medium text-ink">New secret:</strong> use it when the secret may have leaked or someone new manages the website. The old secret stops working at once, so paste the new one into every form&rsquo;s webhook straight away.
              </li>
              {created ? null : serverSecret ? (
                <li>
                  The secret in the server settings is never shown here. Creating a secret here replaces it for the website forms.
                </li>
              ) : null}
              <li>
                <strong className="font-medium text-ink">Disconnect:</strong> forms are refused until an admin connects them again. Fluent Forms still keeps every entry on the website.
              </li>
            </ul>
          </div>
        </Panel>
      ) : null}

      <Panel
        id="forms-received"
        title="Forms on the website"
        description={
          received > 0
            ? `${received} ${received === 1 ? "form has" : "forms have"} sent entries to the dashboard, ${leadForms} ${leadForms === 1 ? "is a lead form" : "are lead forms"}. New entries from a lead form go straight to Leads › First Contact, with a Teamwork card. After a new secret, update the webhook of each form.`
            : "No form has sent an entry to the dashboard yet."
        }
      >
        <div className="flex flex-col gap-5">
          {forms.length > 0 && canManage ? (
            <ReceivedForms forms={forms} />
          ) : forms.length > 0 ? (
            <ul className="flex flex-col divide-y divide-border rounded-lg border border-border text-[13px]">
              {forms.map((form) => (
                <li key={form.name} className="flex justify-between gap-4 px-4 py-2.5">
                  <span className="font-medium text-ink">
                    {form.name}
                    {form.leadForm ? <span className="ml-2">{badge("good", "Lead form")}</span> : null}
                  </span>
                  <span className="text-ink-quiet">
                    {form.lastAt
                      ? `${form.entries.toLocaleString("en-US")} ${form.entries === 1 ? "entry" : "entries"} · last ${formatDate(form.lastAt)}`
                      : "No entry yet"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-ink-quiet">Set up a form below, then send a test entry.</p>
          )}
          {canManage ? (
            <>
              <p className="text-[13px] leading-6 text-ink-body">
                Switching a form to a lead form changes only its <strong className="font-medium text-ink">new</strong> entries; tag earlier ones on Submissions. Entries marked as spam never become leads.
              </p>
              <AddLeadForm />
            </>
          ) : null}
        </div>
      </Panel>

      {canManage ? <VisitSourceSetup dashboardAddress={elementorAddress ?? webhookAddress ?? customHtmlAddress} /> : null}

      {canManage ? (
        <Panel id="forms-setup" title="Set up a form in Fluent Forms" description="For a new form, or to check one. Every form uses the same secret.">
          <div className="flex flex-col gap-5">
            {webhookAddress ? (
              <WebhookAddress base={webhookAddress} />
            ) : (
              <p className="rounded-lg bg-tone-warning-bg px-4 py-3 text-[13px] text-ink-body">
                The dashboard&rsquo;s own address (BETTER_AUTH_URL) is not set, so the webhook address cannot be shown.
              </p>
            )}
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
              <li>In WordPress, open Fluent Forms › the form › Settings &amp; Integrations › WebHook, and add a new webhook.</li>
              <li>Request URL: the webhook address above. Request method: POST. Request body: all data.</li>
              <li>
                Request headers: add one named <code className="rounded bg-muted px-1 font-mono text-xs">X-Webhook-Secret</code> with the webhook secret as its value.
              </li>
              <li>Save, then send a test entry and check that it shows on Submissions.</li>
            </ol>
          </div>
        </Panel>
      ) : null}

      {canManage ? (
        <Panel
          id="forms-setup-elementor"
          title="Set up a form in Elementor"
          description="Elementor Pro forms use the same secret. Elementor cannot add headers itself, so a small plugin on the website adds it."
        >
          <div className="flex flex-col gap-5">
            {elementorAddress ? (
              <CopyField label="Elementor webhook address" value={elementorAddress} />
            ) : (
              <p className="rounded-lg bg-tone-warning-bg px-4 py-3 text-[13px] text-ink-body">
                The dashboard&rsquo;s own address (BETTER_AUTH_URL) is not set, so the webhook address cannot be shown.
              </p>
            )}
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
              <li>
                In <code className="rounded bg-muted px-1 font-mono text-xs">wp-config.php</code>, add{" "}
                <code className="rounded bg-muted px-1 font-mono text-xs">define( &apos;RLA_DASHBOARD_WEBHOOK_SECRET&apos;, &apos;…&apos; );</code> with the
                webhook secret. Never put the secret in the webhook address.
              </li>
              <li>
                Add the code below with the Code Snippets plugin (Run Everywhere), or save it as{" "}
                <code className="rounded bg-muted px-1 font-mono text-xs">wp-content/mu-plugins/rla-dashboard-webhook.php</code> after a line{" "}
                <code className="rounded bg-muted px-1 font-mono text-xs">&lt;?php</code>. It sends the secret only to this dashboard.
              </li>
              <li>In Elementor, edit the form › Actions After Submit › add Webhook, and put it last.</li>
              <li>Webhook URL: the address above. Turn on Advanced Data. Under Form Metadata, keep Date, Time and Page URL.</li>
              <li>Update the page, then send a test entry and check that it shows on Submissions.</li>
            </ol>
            {elementorAddress ? (
              <pre className="overflow-x-auto rounded-lg bg-muted px-4 py-3 font-mono text-xs leading-5 text-ink">
                {elementorPlugin(elementorAddress)}
              </pre>
            ) : null}
          </div>
        </Panel>
      ) : null}

      {canManage ? (
        <Panel
          id="forms-setup-custom-html"
          title="Set up a custom HTML form"
          description="For forms built by hand. Every custom form posts to the same address with the same secret, and names itself in the body. Switch a custom form to a lead form above to send its new entries to Leads › First Contact."
        >
          <div className="flex flex-col gap-5">
            {customHtmlAddress ? (
              <CopyField label="Custom HTML webhook address" value={customHtmlAddress} />
            ) : (
              <p className="rounded-lg bg-tone-warning-bg px-4 py-3 text-[13px] text-ink-body">
                The dashboard&rsquo;s own address (BETTER_AUTH_URL) is not set, so the webhook address cannot be shown.
              </p>
            )}
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
              <li>
                Send each entry from the website&rsquo;s <strong className="font-medium text-ink">server</strong>, after the form is submitted to it. Never from the
                visitor&rsquo;s browser: the secret would be public.
              </li>
              <li>
                POST JSON as below, with the header {code("X-Webhook-Secret")}. {code("submission_id")}, {code("form_name")} and {code("fields")} are required;{" "}
                {code("source")} (the page&rsquo;s address) and {code("submitted_at")} are optional.
              </li>
              <li>
                Make a new {code("submission_id")} (a UUID) for each entry and keep it for that entry&rsquo;s retries: a resend with the same id is answered{" "}
                {code("duplicate")} and stored once.
              </li>
              <li>
                Retry on a network error or a 500 reply, waiting longer each time (the reply&rsquo;s Retry-After says how long). Do not retry a 4xx: 401 is a
                wrong secret, 422 lists what is wrong with the body. A 503 means the website forms are switched off here.
              </li>
              <li>Send a test entry and check that it shows on Submissions under Custom Forms.</li>
            </ol>
            <pre className="overflow-x-auto rounded-lg bg-muted px-4 py-3 font-mono text-xs leading-5 text-ink">
              {CUSTOM_HTML_EXAMPLE.replace("<address>", customHtmlAddress ?? "/api/leads/html")}
            </pre>
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

/** Settings for detecting where each visitor came from: one snippet on the website, for every form. */
function VisitSourceSetup({ dashboardAddress }: { dashboardAddress: string | null }) {
  return (
    <Panel
      id="visit-source-setup"
      title="Detect where visitors come from"
      description="One snippet on the website remembers how each visitor arrived (Google Search, ChatGPT, Claude, Perplexity, LinkedIn, Facebook, Clutch, an ad, an email…) and sends it with every form entry. No form needs a new field. Submissions and Leads then show it under “Came from”."
    >
      <div className="flex flex-col gap-5">
        <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
          <li>
            In WordPress, open Snippets › Add New, choose a PHP snippet, and paste the code below. Set it to {code("Run snippet everywhere")}, then
            save and activate it. Or save it as {code("wp-content/mu-plugins/rla-visit-source.php")} after a line {code("<?php")}.
          </li>
          <li>
            If a caching or optimisation plugin delays or combines scripts, leave this one out of it: the script is small and must run on the first page a
            visitor sees.
          </li>
          <li>
            Open the website from a link such as {code("/?utm_source=test&utm_medium=check")} in a private window, send a test entry with a Fluent Forms
            form and with an Elementor form, and check that each shows &ldquo;test&rdquo; under Came from on Submissions.
          </li>
        </ol>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-6 text-ink-body">
          <li>
            It keeps two visits in a first-party cookie for 90 days: the visitor&rsquo;s <strong className="font-medium text-ink">first</strong> visit, which is
            how they found RLA, and the <strong className="font-medium text-ink">latest</strong> visit that came from somewhere. It holds no name, email or IP
            address. Safari keeps a cookie set by a script for only 7 days, so the website also sends it from the server, at most once a day per
            visitor, with a small {code("rla_visit_source_kept")} cookie that marks the day. If the website asks visitors to consent to analytics
            cookies, list both there.
          </li>
          <li>
            It makes Fluent Forms send its webhooks while the visitor submits, as Elementor does, instead of in the background a moment later. A form then
            waits for the dashboard&rsquo;s reply, usually well under a second.
          </li>
          <li>
            Entries sent before the snippet is installed, resent from wp-admin, or from the Priority Finder quiz (which runs on its own site) show &ldquo;Not
            detected&rdquo;, as do visitors whose browser refuses cookies.
          </li>
        </ul>
        {dashboardAddress ? (
          <CopyCode label="Website snippet (PHP)" code={visitSourcePlugin(dashboardAddress)} />
        ) : (
          <p className="rounded-lg bg-tone-warning-bg px-4 py-3 text-[13px] text-ink-body">
            The dashboard&rsquo;s own address (BETTER_AUTH_URL) is not set, so the snippet cannot be shown.
          </p>
        )}
      </div>
    </Panel>
  );
}
