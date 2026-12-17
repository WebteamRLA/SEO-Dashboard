"use client";

import { createContext, use, useMemo, useState, type ReactNode } from "react";
import { ALL, FilterSelect } from "@/components/data/filter-select";
import { SearchInput } from "@/components/data/search-input";
import type { DateRange } from "@/lib/date-range";
import { LEAD_COLUMNS, leadColumn } from "@/lib/domain/lead-columns";
import { LEAD_SOURCES, type Lead } from "@/lib/types";
import { filterLeads, formOptions } from "./lead-logic";
import { ACTIVE_FILTER_CLASS, ClearFiltersButton, plural } from "./lead-ui";

const SOURCE_OPTIONS = LEAD_SOURCES.map((source) => ({ value: source, label: source }));
const STAGE_OPTIONS = LEAD_COLUMNS.map((column) => ({ value: column.id, label: column.name }));

export interface LeadFilterValues {
  search: string;
  /** A traffic source, or ALL. */
  source: string;
  /** A form name, or ALL. */
  form: string;
  /** A board column id, or ALL. */
  stage: string;
}

const NO_FILTERS: LeadFilterValues = { search: "", source: ALL, form: ALL, stage: ALL };

interface LeadFiltersStore {
  filters: LeadFilterValues;
  setFilter: (key: keyof LeadFilterValues, value: string) => void;
  clear: () => void;
}

const LeadFiltersContext = createContext<LeadFiltersStore | null>(null);

/**
 * The Leads filters, kept above the List and Pipeline pages so switching
 * between the two views keeps what was picked.
 */
export function LeadFiltersProvider({ children }: { children: ReactNode }) {
  const [filters, setFilters] = useState(NO_FILTERS);
  const store = useMemo<LeadFiltersStore>(
    () => ({
      filters,
      setFilter: (key, value) => setFilters((current) => ({ ...current, [key]: value })),
      clear: () => setFilters(NO_FILTERS),
    }),
    [filters],
  );
  return <LeadFiltersContext value={store}>{children}</LeadFiltersContext>;
}

function useLeadFiltersStore(): LeadFiltersStore {
  const store = use(LeadFiltersContext);
  if (!store) throw new Error("useLeadFilters must be used inside LeadFiltersProvider.");
  return store;
}

const columnIdOf = (lead: Lead) => leadColumn(lead.submission?.columnId).id;

/** The leads that pass the filters; `range` limits them to a period, or null for every lead. */
export function useFilteredLeads(leads: readonly Lead[], range: DateRange | null) {
  const { filters } = useLeadFiltersStore();
  const rows = useMemo(
    () =>
      filterLeads(leads, { search: filters.search, source: filters.source, form: filters.form, range, stage: ALL }).filter(
        (lead) => filters.stage === ALL || columnIdOf(lead) === filters.stage,
      ),
    [leads, filters, range],
  );
  const filtered = filters.search.trim() !== "" || filters.source !== ALL || filters.form !== ALL || filters.stage !== ALL;
  return { rows, filtered, stage: filters.stage };
}

/** Search, Traffic Sources, All forms and All stages, the same on List and Pipeline. */
export function LeadFilterBar({ leads, shown }: { leads: readonly Lead[]; shown: number }) {
  const { filters, setFilter, clear } = useLeadFiltersStore();
  const forms = useMemo(() => formOptions(leads), [leads]);
  const filtered = filters.search.trim() !== "" || filters.source !== ALL || filters.form !== ALL || filters.stage !== ALL;
  const active = (value: string) => (value !== ALL ? ACTIVE_FILTER_CLASS : undefined);

  return (
    <div className="flex flex-col flex-wrap gap-2 sm:flex-row sm:items-center">
      <SearchInput value={filters.search} onChange={(value) => setFilter("search", value)} placeholder="Search lead, contact or email" />
      <FilterSelect
        label="Filter by traffic source"
        allLabel="Traffic Sources"
        value={filters.source}
        options={SOURCE_OPTIONS}
        onChange={(value) => setFilter("source", value)}
        className={active(filters.source)}
      />
      <FilterSelect
        label="Filter by form"
        allLabel="All forms"
        value={filters.form}
        options={forms}
        onChange={(value) => setFilter("form", value)}
        className={active(filters.form)}
      />
      <FilterSelect
        label="Filter by pipeline stage"
        allLabel="All stages"
        value={filters.stage}
        options={STAGE_OPTIONS}
        onChange={(value) => setFilter("stage", value)}
        className={active(filters.stage)}
      />
      {filtered ? <ClearFiltersButton onClick={clear} /> : null}
      <span className="text-xs text-ink-quiet sm:ml-auto">{plural(shown, "lead")}</span>
    </div>
  );
}
