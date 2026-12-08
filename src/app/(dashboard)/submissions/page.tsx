import type { Metadata } from "next";
import { resolvePagePeriod } from "@/lib/data/calendar";
import { getSubmissions } from "@/lib/data/submissions";
import { describePeriod } from "@/lib/date-range";
import { SubmissionsView } from "@/features/submissions/submissions-view";
import { requireSessionUser } from "@/server/auth/session";

export const metadata: Metadata = { title: "Submissions" };

export default async function SubmissionsPage({
  searchParams,
}: {
  searchParams: Promise<{
    range?: string | string[];
    from?: string | string[];
    to?: string | string[];
    month?: string | string[];
  }>;
}) {
  const [user, period, submissions] = await Promise.all([requireSessionUser(), resolvePagePeriod(await searchParams), getSubmissions()]);
  return (
    <SubmissionsView
      submissions={submissions}
      range={period.range}
      periodText={describePeriod(period)}
      canDelete={user.role === "admin"}
    />
  );
}
