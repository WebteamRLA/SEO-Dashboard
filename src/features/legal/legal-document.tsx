import type { ReactNode } from "react";
import Link from "next/link";

/**
 * The public legal pages (/terms, /privacy). They sit outside the dashboard
 * shell and its sign-in check, because Intuit and anyone connecting
 * QuickBooks must be able to read them without an account.
 */

export const LEGAL = {
  company: "Spectrum Marketing Solutions, LLC",
  brand: "Right Left Agency",
  product: "RLA SEO Dashboard",
  site: "seo.rightleftagency.com",
  contactEmail: "webteam@rightleftagency.com",
  /** Change this whenever either document's wording changes. */
  effectiveDate: "December 7, 2026",
} as const;

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

const PAGES = [
  { href: "/terms", label: "End-User License Agreement" },
  { href: "/privacy", label: "Privacy Policy" },
] as const;

export function LegalDocument({
  current,
  title,
  intro,
  sections,
}: {
  current: (typeof PAGES)[number]["href"];
  title: string;
  intro: ReactNode;
  sections: LegalSection[];
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface-subtle">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-6">
          <Link href="/login" className="flex flex-col gap-1 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/rla-logo.svg" alt="Right Left Agency" width={166} height={17} className="block h-auto w-[166px]" />
            <span className="pl-5 text-[11px] leading-[1.2] tracking-[0.08em] text-[#556cce] uppercase">SEO Dashboard</span>
          </Link>
          <nav aria-label="Legal documents" className="flex flex-wrap gap-1 text-[13px]">
            {PAGES.map((page) => (
              <Link
                key={page.href}
                href={page.href}
                aria-current={page.href === current ? "page" : undefined}
                className="rounded-md px-2.5 py-1.5 text-ink-quiet transition-colors hover:bg-muted hover:text-ink aria-[current=page]:bg-tone-info-bg aria-[current=page]:font-medium aria-[current=page]:text-primary"
              >
                {page.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <div className="lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-10">
          <aside className="hidden lg:block">
            <nav aria-label="On this page" className="sticky top-8">
              <p className="mb-3 text-[11px] font-medium tracking-[0.08em] text-ink-quiet uppercase">On this page</p>
              <ol className="flex flex-col gap-0.5 border-l border-line text-[13px]">
                {sections.map((section, index) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`} className="-ml-px block border-l border-transparent py-1 pl-3 text-ink-quiet transition-colors hover:border-ink-quiet hover:text-ink">
                      {index + 1}. {section.title}
                    </a>
                  </li>
                ))}
              </ol>
            </nav>
          </aside>

          <article className="min-w-0 rounded-2xl border border-border bg-card px-5 py-7 shadow-[0_1px_2px_#1118270a,0_12px_32px_#1118270a] sm:px-10 sm:py-10">
            <header className="border-b border-border pb-6">
              <p className="text-[11px] font-medium tracking-[0.08em] text-[#556cce] uppercase">{LEGAL.product}</p>
              <h1 className="mt-2 text-2xl leading-tight font-semibold tracking-tight text-ink sm:text-3xl">{title}</h1>
              <p className="mt-2 text-[13px] text-ink-quiet">Effective {LEGAL.effectiveDate}</p>
              <div className="mt-5 text-[15px] leading-7 text-ink-body [&_p+p]:mt-3">{intro}</div>
            </header>

            <details className="mt-6 rounded-lg border border-border bg-surface-subtle px-4 py-3 text-[13px] lg:hidden">
              <summary className="cursor-pointer font-medium text-ink">On this page</summary>
              <ol className="mt-2 flex flex-col gap-1.5 pb-1">
                {sections.map((section, index) => (
                  <li key={section.id}>
                    <a href={`#${section.id}`} className="text-ink-quiet hover:text-ink">
                      {index + 1}. {section.title}
                    </a>
                  </li>
                ))}
              </ol>
            </details>

            {sections.map((section, index) => (
              <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="mt-9 scroll-mt-6">
                <h2 id={`${section.id}-title`} className="text-lg leading-snug font-semibold tracking-tight text-ink">
                  {index + 1}. {section.title}
                </h2>
                <div className="mt-3 text-[15px] leading-7 text-ink-body [&_a]:font-medium [&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-primary-hover [&_h3]:mt-5 [&_h3]:text-[15px] [&_h3]:font-semibold [&_h3]:text-ink [&_li]:mt-1.5 [&_li]:pl-1 [&_ol]:mt-3 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:mt-3 [&_p:first-child]:mt-0 [&_strong]:font-semibold [&_strong]:text-ink [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
                  {section.body}
                </div>
              </section>
            ))}
          </article>
        </div>
      </main>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex w-full max-w-5xl flex-col gap-2 px-4 py-6 text-xs text-ink-quiet sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            © 2026 {LEGAL.company} ({LEGAL.brand})
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <Link href="/terms" className="hover:text-ink">EULA</Link>
            <Link href="/privacy" className="hover:text-ink">Privacy</Link>
            <a href={`mailto:${LEGAL.contactEmail}`} className="hover:text-ink">{LEGAL.contactEmail}</a>
          </p>
        </div>
      </footer>
    </div>
  );
}

/** A highlighted summary box at the top of a document. */
export function KeyPoints({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-5 rounded-xl border border-[#d6e6f7] bg-tone-info-bg px-5 py-4">
      <p className="text-[13px] font-semibold text-ink">{title}</p>
      <ul className="mt-2 list-disc pl-5 text-[14px] leading-6 text-ink-body [&_li]:mt-1">{children}</ul>
    </div>
  );
}

export function ContactLine() {
  return (
    <p>
      {LEGAL.company} ({LEGAL.brand})
      <br />
      Email: <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>
    </p>
  );
}
