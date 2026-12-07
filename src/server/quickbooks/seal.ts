import "server-only";
import { createSealer } from "@/server/secrets/seal";

/**
 * QuickBooks tokens are stored encrypted with a key derived from
 * BETTER_AUTH_SECRET, so a database copy alone cannot reach the books.
 * Changing that secret means connecting QuickBooks again.
 */
export const { seal, unseal } = createSealer("quickbooks-tokens", "QuickBooks");
