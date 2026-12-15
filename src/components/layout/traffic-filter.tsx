"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { ChevronDown, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  parseTrafficSegment,
  TRAFFIC_PARAM,
  TRAFFIC_SEGMENTS,
  trafficSegmentLabel,
  type TrafficOption,
} from "@/lib/traffic-segment";

/**
 * Which visits the page counts: all traffic, organic search, direct or paid,
 * or only the `options` the page offers.
 * The URL holds it (`?traffic=organic`); all traffic leaves it out. The period
 * filter keeps it, since it copies every other search param. With one option
 * there is nothing to choose, so it is a plain label.
 */
export function TrafficFilter({ options = TRAFFIC_SEGMENTS }: { options?: readonly TrafficOption[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const segment = parseTrafficSegment(searchParams.get(TRAFFIC_PARAM) ?? undefined, options);
  const label = trafficSegmentLabel(segment, options);

  function choose(next: string) {
    const params = new URLSearchParams(searchParams);
    const value = parseTrafficSegment(next, options);
    if (value === "all") params.delete(TRAFFIC_PARAM);
    else params.set(TRAFFIC_PARAM, value);
    const query = params.toString();
    startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  }

  if (options.length === 1) {
    return <span className="px-1 text-sm font-medium whitespace-nowrap text-ink">{label}</span>;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          aria-busy={isPending}
          aria-label={`Traffic: ${label}`}
          className="h-[38px] gap-2 px-3 text-sm font-normal text-ink"
        >
          <Filter className="size-4 text-ink-quiet" aria-hidden />
          <span className="truncate font-medium">{label}</span>
          <ChevronDown className="size-3.5 text-ink-quiet" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8} className="w-48">
        <DropdownMenuLabel className="text-[11px] font-semibold tracking-wide text-ink-quiet uppercase">Traffic</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={segment} onValueChange={choose}>
          {options.map((entry) => (
            <DropdownMenuRadioItem key={entry.id} value={entry.id} className="h-9 px-2">
              {entry.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
