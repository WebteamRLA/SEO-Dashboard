/** "/blog/x/" for this site's pages; another site keeps its host, so it does not read as ours. */
export function displayUrl(url: string, kind: "internal" | "external" = "internal"): string {
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname}${parsed.search}` || "/";
    return kind === "external" ? `${parsed.hostname.replace(/^www\./, "")}${path === "/" ? "" : path}` : path;
  } catch {
    return url;
  }
}
