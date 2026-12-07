import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, KeyPoints, LEGAL, LegalDocument, type LegalSection } from "@/features/legal/legal-document";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How the ${LEGAL.product} collects, uses, stores, and protects information, including data read from QuickBooks Online.`,
};

/*
 * Every statement about QuickBooks here describes src/server/quickbooks and
 * src/app/api/quickbooks. Change this page when that code changes what it
 * reads, stores, or keeps.
 */

const sections: LegalSection[] = [
  {
    id: "scope",
    title: "Who we are and what this covers",
    body: (
      <>
        <p>
          The {LEGAL.product} (the &ldquo;Dashboard&rdquo;) is a private, internal reporting tool operated by {LEGAL.company}, doing
          business as {LEGAL.brand} (&ldquo;we&rdquo;, &ldquo;us&rdquo;). It is available at {LEGAL.site} to people we have invited and
          brings together our website leads, project work, search and analytics data, and revenue reporting from QuickBooks Online.
        </p>
        <p>
          This policy covers the Dashboard only. It does not cover our public website or the services of Intuit, Google, or any other
          provider, which have their own privacy policies.
        </p>
      </>
    ),
  },
  {
    id: "collect",
    title: "Information we collect",
    body: (
      <>
        <h3>Account information</h3>
        <p>The Dashboard has no passwords. You sign in with a Google account that an administrator has invited. We store:</p>
        <ul>
          <li>your name, email address, and profile picture as provided by Google, and your Google account identifier;</li>
          <li>your role in the Dashboard (admin, manager, or member) and the invitation that granted access;</li>
          <li>sign-in session records, including the IP address and browser type used to sign in, and when the session expires;</li>
          <li>your notification preferences.</li>
        </ul>

        <h3>QuickBooks Online information</h3>
        <p>
          A Dashboard administrator may connect a QuickBooks Online company. Authorization happens on Intuit&rsquo;s own sign-in page: we
          never see or store your Intuit username or password. Once connected, we keep a <strong>connection record</strong> made up of:
        </p>
        <ul>
          <li>the QuickBooks company ID (realm ID) and company name;</li>
          <li>the date of the connection and the name of the administrator who made it;</li>
          <li>the OAuth access token and refresh token Intuit issues, stored encrypted, and when each expires.</li>
        </ul>
        <p>Using that connection, the Dashboard <strong>reads</strong> the following from QuickBooks Online:</p>
        <ul>
          <li>company information (the company name);</li>
          <li>customers: display name, company name, and primary email address;</li>
          <li>payments and sales receipts from the last two years: date, amount, currency, and customer;</li>
          <li>invoices from the last two years: invoice number, date, due date, total, open balance, and customer.</li>
        </ul>
        <p>
          The Dashboard does not read bank accounts, payroll, employees, vendors, bills, expenses, tax information, or any other
          QuickBooks records beyond those listed above, and it <strong>never creates, changes, or deletes</strong> anything in
          QuickBooks. Its access is read-only in practice.
        </p>

        <h3>Business data from other connected services</h3>
        <p>To do its job, the Dashboard also holds or reads business information about our own operations:</p>
        <ul>
          <li>
            enquiries submitted through forms on our website (for example a contact&rsquo;s name, email, phone number, company, message, and
            the page and campaign they came from);
          </li>
          <li>projects, tasks, and deal cards from our Teamwork account;</li>
          <li>aggregated search and traffic figures for our website from Google Search Console and Google Analytics;</li>
          <li>planning and lead spreadsheets we import, and notes and changes our team makes in the Dashboard.</li>
        </ul>

        <h3>Cookies</h3>
        <p>We use only cookies that are strictly necessary for the Dashboard to work:</p>
        <ul>
          <li>a session cookie that keeps you signed in;</li>
          <li>
            a short-lived security cookie, valid for 10 minutes, set while an administrator connects QuickBooks. It ties Intuit&rsquo;s
            response to the browser that started the connection so the connection cannot be forged.
          </li>
        </ul>
        <p>We do not use advertising cookies, analytics trackers, or tracking pixels in the Dashboard.</p>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use information",
    body: (
      <>
        <p>We use QuickBooks Online data only to show revenue reporting inside the Dashboard to authorized users, namely:</p>
        <ul>
          <li>money received in a chosen period, compared with the period before;</li>
          <li>a twelve-month revenue trend;</li>
          <li>revenue by lead source, by matching QuickBooks customers to website leads by email address or company name;</li>
          <li>top clients and open invoice balances.</li>
        </ul>
        <p>
          We do not use QuickBooks data for advertising or marketing, we do not sell it, we do not build profiles of individuals from it,
          and we do not use it to train artificial intelligence models.
        </p>
        <p>We use account information to sign you in, apply your role&rsquo;s permissions, and send the invitations and notifications you have chosen.</p>
        <p>We use all information as needed to keep the Dashboard secure, prevent misuse, fix problems, and meet legal obligations.</p>
      </>
    ),
  },
  {
    id: "storage",
    title: "How we store and protect information",
    body: (
      <>
        <ul>
          <li>
            <strong>Hosting.</strong> The Dashboard runs on Vercel, and its database is a managed PostgreSQL database hosted by Neon.
            Their servers may be located outside your country.
          </li>
          <li>
            <strong>Encryption in transit.</strong> All traffic to the Dashboard, and all of its calls to Intuit and other providers,
            uses HTTPS (TLS).
          </li>
          <li>
            <strong>Encrypted QuickBooks tokens.</strong> QuickBooks access and refresh tokens are encrypted with AES-256-GCM before they
            are saved, using a key that is kept outside the database. A copy of the database alone cannot be used to reach your books.
            Tokens are never sent to anyone&rsquo;s browser and are never written to logs.
          </li>
          <li>
            <strong>QuickBooks accounting data is not stored.</strong> Customer, payment, sales receipt, and invoice data read from
            QuickBooks is never written to our database or to files. It is held only in temporary server memory so pages load quickly,
            refreshed from QuickBooks at most every 10 minutes, and discarded when the server process restarts.
          </li>
          <li>
            <strong>Access control.</strong> Only invited users can sign in, and every page and data request checks who is signed in.
            Only administrators can connect or disconnect QuickBooks.
          </li>
          <li>
            <strong>Logs.</strong> When something fails, our servers record a short error description (for example, the status code
            Intuit returned). These logs do not contain tokens or financial records.
          </li>
        </ul>
        <p>No system is perfectly secure, but we review these safeguards as the Dashboard changes.</p>
      </>
    ),
  },
  {
    id: "sharing",
    title: "How we share information",
    body: (
      <>
        <p>We do not sell or rent personal information or QuickBooks data. We share information only:</p>
        <ul>
          <li>
            <strong>with authorized users of the Dashboard</strong>, who are members of our team signed in with an invited account;
          </li>
          <li>
            <strong>with service providers that run the Dashboard for us</strong>: Vercel (hosting), Neon (database), Google (sign-in),
            and Resend (delivery of invitation and notification emails). They may process information only to provide their service to
            us. QuickBooks data is not included in any email;
          </li>
          <li>
            <strong>with Intuit</strong>, to the extent needed to request data from QuickBooks Online through its API;
          </li>
          <li>
            <strong>when required by law</strong>, or to protect the rights, property, or safety of {LEGAL.brand}, our clients, or others;
          </li>
          <li>
            <strong>in a business transfer</strong>, such as a merger or sale of assets, subject to this policy.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "retention",
    title: "Retention and disconnecting QuickBooks",
    body: (
      <>
        <h3>QuickBooks</h3>
        <ul>
          <li>
            <strong>Disconnecting in the Dashboard.</strong> An administrator can disconnect at any time on the{" "}
            <Link href="/quickbooks/disconnect">QuickBooks disconnect page</Link> or the Revenue page. The connection record and encrypted tokens are deleted from our database at once, the tokens are revoked at Intuit, and
            the Dashboard immediately stops reading and showing QuickBooks data.
          </li>
          <li>
            <strong>Disconnecting in QuickBooks.</strong> You can also disconnect the Dashboard from the connected apps list in your
            QuickBooks Online account. Intuit then revokes the tokens, the Dashboard can no longer read your books, and Intuit sends you
            to our disconnect page. The revoked, encrypted tokens remain in our database, unusable, until an administrator removes them
            on that page or connects again, which replaces them. You can also ask us to remove them (see &ldquo;Your choices and
            rights&rdquo;).
          </li>
          <li>
            <strong>Unused connections.</strong> If the Dashboard is not used for a long time, Intuit&rsquo;s refresh token expires (Intuit
            currently sets this at about 100 days) and the connection stops working until an administrator connects again.
          </li>
          <li>
            <strong>Accounting data</strong> read from QuickBooks is never stored, as described above, so there is nothing to retain after
            disconnection.
          </li>
        </ul>

        <h3>Other information</h3>
        <ul>
          <li>Sign-in sessions expire after a period without use, after which they can no longer be used to access the Dashboard.</li>
          <li>
            Account information is kept while you have access. When an administrator removes your access, you can no longer sign in, and
            you may ask us to delete your account information.
          </li>
          <li>
            Business records such as leads, notes, and imported spreadsheets are kept for as long as we need them for our business or to
            meet legal, accounting, or reporting obligations.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "rights",
    title: "Your choices and rights",
    body: (
      <>
        <p>
          You can disconnect QuickBooks at any time as described above. You may also ask us to access, correct, export, or delete personal
          information we hold about you, or to remove a QuickBooks connection record, by emailing{" "}
          <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a>. We will verify the request and respond within 30 days.
          Depending on where you live, you may have further rights under local law, and we will honor them as required.
        </p>
        <p>
          The records in your QuickBooks company are held by Intuit and governed by{" "}
          <a href="https://www.intuit.com/privacy/statement/" target="_blank" rel="noopener noreferrer">
            Intuit&rsquo;s Global Privacy Statement
          </a>
          ; deleting data from the Dashboard does not change anything in QuickBooks.
        </p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: <p>The Dashboard is a business tool for invited team members. It is not directed to, and we do not knowingly collect information from, anyone under 18.</p>,
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        If we change how the Dashboard handles information, we will update this page and its effective date. If a change materially
        affects how QuickBooks data is used, we will notify the administrators who connected QuickBooks before it takes effect.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <>
        <p>Questions or requests about this policy or your data:</p>
        <ContactLine />
        <p>
          Use of the Dashboard is also governed by our <Link href="/terms">End-User License Agreement</Link>.
        </p>
      </>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalDocument
      current="/privacy"
      title="Privacy Policy"
      intro={
        <>
          <p>
            This policy explains what information the {LEGAL.product} collects, how we use, store, and protect it, how long we keep it,
            and how to disconnect QuickBooks Online.
          </p>
          <KeyPoints title="In short">
            <li>QuickBooks access is read-only. The Dashboard never creates, changes, or deletes anything in your books.</li>
            <li>QuickBooks tokens are stored encrypted. Customer, payment, and invoice data is never saved to our database.</li>
            <li>We never sell your data or use it for advertising.</li>
            <li>An administrator can disconnect QuickBooks at any time, which deletes the stored tokens and revokes them at Intuit.</li>
          </KeyPoints>
        </>
      }
      sections={sections}
    />
  );
}
