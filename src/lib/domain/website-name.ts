/** Second-level endings sold like a top-level one: "acme.co.uk" is Acme, not Co. */
const SECOND_LEVEL = new Set(["co", "com", "net", "org", "gov", "edu", "ac"]);

/** Sites where each customer has a subdomain: "acme.myshopify.com" is Acme. */
const HOSTED = new Set(["myshopify", "wixsite", "squarespace", "wordpress", "webflow", "godaddysites", "weebly", "blogspot"]);

/** Profile pages, whose address names the network and not the company. */
const NETWORKS = new Set(["linkedin", "facebook", "instagram", "twitter", "x", "tiktok", "youtube", "google", "linktr"]);

/**
 * The name in a website address: "https://www.rightleftagency.com/" →
 * "Rightleftagency". Null for text that is not an address, or one that does
 * not name the company.
 */
export function websiteName(value: string): string | null {
  const text = value.trim();
  if (!text || /[\s@]/.test(text)) return null;
  let host: string;
  try {
    host = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`).hostname;
  } catch {
    return null;
  }
  const parts = host.replace(/^www\./, "").split(".").filter(Boolean);
  // No ending ("none", "n/a"), an IP address, or a name in another script, which arrives encoded.
  if (parts.length < 2 || !/^[a-z]{2,}$/.test(parts.at(-1)!)) return null;
  const hasSecondLevel = parts.length > 2 && parts.at(-1)!.length === 2 && SECOND_LEVEL.has(parts.at(-2)!);
  const names = parts.slice(0, hasSecondLevel ? -2 : -1);
  const site = names.at(-1)!;
  const name = HOSTED.has(site) ? names.at(-2) : site;
  if (!name || NETWORKS.has(name) || name.startsWith("xn--")) return null;
  return name.charAt(0).toUpperCase() + name.slice(1);
}
