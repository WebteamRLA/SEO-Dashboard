import type { DeliveryModule, DeliveryStatus, Phase, Progress, StatusTone } from "@/lib/types";
import { toProgress } from "./progress";

export const DELIVERY_STATUS_META: Record<DeliveryStatus, { label: string; tone: StatusTone }> = {
  "not-started": { label: "Not started", tone: "neutral" },
  "frontend-preview": { label: "Frontend preview", tone: "info" },
  "in-progress": { label: "In progress", tone: "warning" },
  "in-review": { label: "In review", tone: "serious" },
  complete: { label: "Complete", tone: "good" },
};

export function moduleProgress(module: DeliveryModule): Progress {
  return toProgress(module.steps.filter((step) => step.done).length, module.steps.length);
}

export function phaseProgress(modules: readonly DeliveryModule[], phase: Phase): Progress {
  const steps = modules.filter((module) => module.phase === phase).flatMap((m) => m.steps);
  return toProgress(steps.filter((step) => step.done).length, steps.length);
}

const STATUS_ORDER: readonly DeliveryStatus[] = ["complete", "frontend-preview", "not-started", "in-review", "in-progress"];

/** A phase's modules in display order: complete ones first, the ones in progress last. */
export function phaseModules(modules: readonly DeliveryModule[], phase: Phase): DeliveryModule[] {
  return modules
    .filter((module) => module.phase === phase)
    .sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));
}
