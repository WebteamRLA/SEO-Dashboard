import { describe, expect, it } from "vitest";
import { websiteName } from "./website-name";

describe("websiteName", () => {
  it.each([
    ["https://rightleftagency.com", "Rightleftagency"],
    ["https://www.rightleftagency.com/expo/?utm_source=x", "Rightleftagency"],
    ["RightLeftAgency.com", "Rightleftagency"],
    ["shop.example.io", "Example"],
    ["https://example.co.uk/", "Example"],
    ["example.com.au", "Example"],
    ["my-brand.co", "My-brand"],
    ["acme.myshopify.com", "Acme"],
  ])("%s → %s", (address, name) => {
    expect(websiteName(address)).toBe(name);
  });

  it.each(["", "none", "n/a", "No website yet", "ada@example.com", "192.0.2.10", "https://", "https://www.linkedin.com/company/acme"])(
    "has no name for %j",
    (value) => {
      expect(websiteName(value)).toBeNull();
    },
  );
});
