import { describe, expect, it } from "vitest";
import type { DeliveryModule, DeliveryStatus, Phase } from "@/lib/types";
import { phaseModules } from "./delivery";

const entry = (id: string, status: DeliveryStatus, phase: Phase = "P2"): DeliveryModule => ({ id, name: id, phase, plannedDate: null, status, steps: [] });

describe("phaseModules", () => {
  it("puts complete modules first and the ones in progress last, keeping the listed order within a status", () => {
    const modules = [entry("a", "in-progress"), entry("b", "complete"), entry("c", "not-started"), entry("d", "in-progress"), entry("e", "complete"), entry("x", "complete", "P3")];
    expect(phaseModules(modules, "P2").map((m) => m.id)).toEqual(["b", "e", "c", "a", "d"]);
  });
});
