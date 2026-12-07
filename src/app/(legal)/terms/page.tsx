import type { Metadata } from "next";
import Link from "next/link";
import { ContactLine, KeyPoints, LEGAL, LegalDocument, type LegalSection } from "@/features/legal/legal-document";

export const metadata: Metadata = {
  title: "End-User License Agreement",
  description: `The terms under which invited users may use the ${LEGAL.product}, including its QuickBooks Online integration.`,
};

const sections: LegalSection[] = [
  {
    id: "agreement",
    title: "Agreement",
    body: (
      <>
        <p>
          This End-User License Agreement (the &ldquo;Agreement&rdquo;) is between {LEGAL.company}, doing business as {LEGAL.brand}{" "}
          (&ldquo;we&rdquo;, &ldquo;us&rdquo;), and you, the person using the {LEGAL.product} at {LEGAL.site} (the
          &ldquo;Dashboard&rdquo;). If you use the Dashboard on behalf of an organization, you confirm that you are authorized to accept
          this Agreement for it.
        </p>
        <p>By signing in to or using the Dashboard, you agree to this Agreement. If you do not agree, do not use the Dashboard.</p>
      </>
    ),
  },
  {
    id: "eligibility",
    title: "Who may use the Dashboard",
    body: (
      <p>
        The Dashboard is a private, internal business tool. It is not offered to the public. Only people invited by a Dashboard
        administrator, such as our employees, contractors, and other authorized personnel, may use it, and only with the Google account
        that was invited. Each user is given a role (admin, manager, or member) that controls what they can do.
      </p>
    ),
  },
  {
    id: "license",
    title: "License",
    body: (
      <p>
        While you are authorized, we grant you a limited, personal, non-exclusive, non-transferable, non-sublicensable, revocable license
        to access and use the Dashboard for the internal business purposes of {LEGAL.brand}, in line with this Agreement and the role you
        have been given. All rights not expressly granted are reserved.
      </p>
    ),
  },
  {
    id: "restrictions",
    title: "Restrictions",
    body: (
      <>
        <p>You agree not to:</p>
        <ul>
          <li>share your account or let anyone else use the Dashboard through it;</li>
          <li>access, or try to access, data, features, or accounts you are not authorized to use;</li>
          <li>copy, modify, distribute, sell, or lease any part of the Dashboard, or reverse engineer or attempt to extract its source code, except where the law allows this despite this restriction;</li>
          <li>interfere with or disrupt the Dashboard, or bypass any security, authentication, or rate-limiting measure;</li>
          <li>use automated tools to scrape or bulk-download data from the Dashboard;</li>
          <li>disclose information from the Dashboard to anyone not authorized to see it, or use it for any purpose other than our business;</li>
          <li>use the Dashboard in violation of any law or of the terms of any connected service.</li>
        </ul>
      </>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <p>
        You sign in with Google. You are responsible for keeping your Google account secure and for activity in the Dashboard under your
        account. Tell us at once at <a href={`mailto:${LEGAL.contactEmail}`}>{LEGAL.contactEmail}</a> if you believe your account has been
        used without your permission.
      </p>
    ),
  },
  {
    id: "quickbooks",
    title: "QuickBooks Online integration",
    body: (
      <>
        <h3>Connecting</h3>
        <p>
          Only Dashboard administrators can connect a QuickBooks Online company. By connecting one, you confirm that you are authorized by
          that company to give the Dashboard access to its QuickBooks data. You approve the connection on Intuit&rsquo;s own sign-in page;
          we never receive your Intuit password.
        </p>
        <h3>What the Dashboard does with QuickBooks</h3>
        <p>
          The Dashboard reads company information, customers, payments, sales receipts, and invoices in order to show revenue reporting to
          authorized users. It does not create, change, or delete any record in QuickBooks. What is read, how it is protected, and how long
          anything is kept are described in our <Link href="/privacy">Privacy Policy</Link>.
        </p>
        <h3>Disconnecting</h3>
        <p>
          An administrator can disconnect QuickBooks at any time on the <Link href="/quickbooks/disconnect">QuickBooks disconnect
          page</Link> or the Revenue page, which deletes the stored tokens and revokes them at Intuit. A QuickBooks user with the right permissions can also disconnect the Dashboard from the
          connected apps list in QuickBooks Online.
        </p>
        <h3>Reporting, not advice</h3>
        <p>
          Revenue figures in the Dashboard are calculated from QuickBooks data for internal reporting. QuickBooks remains the system of
          record. Nothing in the Dashboard is accounting, tax, legal, or financial advice, and figures may differ from your books when
          QuickBooks data changes, is incomplete, or is matched to leads imperfectly.
        </p>
        <h3>Intuit</h3>
        <p>
          QuickBooks and Intuit are trademarks of Intuit Inc. The Dashboard is not made, endorsed, or supported by Intuit. Your use of
          QuickBooks Online is governed by your agreement with Intuit, and Intuit is not a party to this Agreement or responsible for the
          Dashboard.
        </p>
      </>
    ),
  },
  {
    id: "third-party",
    title: "Other third-party services",
    body: (
      <p>
        The Dashboard also works with services such as Google (sign-in, Search Console, and Analytics) and Teamwork. Each is provided by
        its own operator under its own terms. We are not responsible for their availability, accuracy, or changes, and a feature that
        depends on one of them may stop working if that service changes or becomes unavailable.
      </p>
    ),
  },
  {
    id: "data",
    title: "Data and privacy",
    body: (
      <p>
        Data in your QuickBooks company remains yours, or your organization&rsquo;s. You grant us permission to access and process it only
        as needed to operate the Dashboard as described in this Agreement and the <Link href="/privacy">Privacy Policy</Link>, which forms
        part of this Agreement.
      </p>
    ),
  },
  {
    id: "confidentiality",
    title: "Confidentiality",
    body: (
      <p>
        Information shown in the Dashboard, including revenue, client, lead, and project information, is confidential business
        information of {LEGAL.brand} and its clients. You must keep it confidential, use it only for authorized business purposes, and
        not copy or share it outside the people authorized to see it. This obligation continues after your access ends.
      </p>
    ),
  },
  {
    id: "ip",
    title: "Ownership",
    body: (
      <p>
        The Dashboard, including its software, design, and content (other than data that belongs to you or to third parties), is owned by
        {" "}{LEGAL.company} and protected by intellectual property laws. This Agreement does not transfer any ownership to you.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Changes and availability",
    body: (
      <p>
        We may change, add, or remove features, or suspend or discontinue the Dashboard, at any time. We do not promise that the Dashboard
        will be available at any particular time or free of errors.
      </p>
    ),
  },
  {
    id: "termination",
    title: "Termination",
    body: (
      <p>
        We may suspend or end your access at any time, for example when your role or engagement with {LEGAL.brand} ends or if you breach
        this Agreement. Your license ends when your access ends, and you must stop using the Dashboard. Sections on restrictions,
        confidentiality, ownership, disclaimers, limitation of liability, and governing law continue to apply after termination.
      </p>
    ),
  },
  {
    id: "warranty",
    title: "Disclaimer of warranties",
    body: (
      <p>
        To the fullest extent permitted by law, the Dashboard is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without
        warranties of any kind, whether express, implied, or statutory, including warranties of merchantability, fitness for a particular
        purpose, title, non-infringement, and accuracy.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Limitation of liability",
    body: (
      <p>
        To the fullest extent permitted by law, {LEGAL.company} and its members, officers, employees, and contractors will not be liable for
        any indirect, incidental, special, consequential, or punitive damages, or for any loss of profits, revenue, data, or business
        opportunity, arising out of or relating to the Dashboard or this Agreement, even if advised of the possibility of such damages.
        Nothing in this Agreement limits liability that cannot be limited by law.
      </p>
    ),
  },
  {
    id: "law",
    title: "Governing law",
    body: (
      <p>
        This Agreement is governed by the laws of the state in which {LEGAL.company} is organized, without regard to its conflict-of-law
        rules. Any dispute arising out of or relating to this Agreement will be brought in the state or federal courts located in that
        state, and you consent to their jurisdiction.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this Agreement",
    body: (
      <p>
        We may update this Agreement from time to time. We will post the updated version on this page with a new effective date. If you
        keep using the Dashboard after an update takes effect, you accept the updated Agreement.
      </p>
    ),
  },
  {
    id: "general",
    title: "General",
    body: (
      <p>
        If any part of this Agreement is found unenforceable, the rest remains in effect. Our failure to enforce a provision is not a
        waiver of it. You may not assign this Agreement without our written consent. This Agreement and the Privacy Policy are the entire
        agreement between you and us about the Dashboard.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <>
        <p>Questions about this Agreement:</p>
        <ContactLine />
      </>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalDocument
      current="/terms"
      title="End-User License Agreement"
      intro={
        <>
          <p>
            These terms govern your use of the {LEGAL.product}, a private reporting tool operated by {LEGAL.company} ({LEGAL.brand}),
            including its connection to QuickBooks Online.
          </p>
          <KeyPoints title="In short">
            <li>The Dashboard is for invited users and internal business use only.</li>
            <li>Only administrators can connect QuickBooks Online, and access is read-only.</li>
            <li>QuickBooks can be disconnected at any time, from the Dashboard or from QuickBooks.</li>
            <li>Revenue figures are for internal reporting, not accounting or financial advice.</li>
          </KeyPoints>
        </>
      }
      sections={sections}
    />
  );
}
