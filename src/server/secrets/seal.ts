import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Tokens from outside services are stored encrypted (AES-256-GCM) with a key
 * derived from BETTER_AUTH_SECRET and a purpose, so a database copy alone
 * cannot reach the service and one purpose's key cannot open another's.
 * Changing that secret means connecting the services again.
 */
export function createSealer(purpose: string, service: string) {
  function key(): Buffer {
    const secret = process.env.BETTER_AUTH_SECRET?.trim();
    if (!secret) throw new Error(`BETTER_AUTH_SECRET is not set, so ${service} tokens cannot be stored safely.`);
    return createHash("sha256").update(`${purpose}:${secret}`).digest();
  }

  return {
    seal(plain: string): string {
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key(), iv);
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return [iv, cipher.getAuthTag(), body].map((part) => part.toString("base64url")).join(".");
    },
    unseal(sealed: string): string {
      const [iv, tag, body] = sealed.split(".").map((part) => Buffer.from(part, "base64url"));
      if (!iv || !tag || !body) throw new Error(`A stored ${service} token is damaged.`);
      const decipher = createDecipheriv("aes-256-gcm", key(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString("utf8");
    },
  };
}
