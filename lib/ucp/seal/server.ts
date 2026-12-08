import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { z } from "zod";

import { shopConfig } from "@/lib/config";
import { decodeUcpSecret, UCP_SECRET_ENV } from "@/lib/ucp/env";

/** What a sealed token is for. A token opens only as the purpose it was sealed for. */
export type SealPurpose = "cart" | "checkout" | "handoff";

const FORMAT_VERSION = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;
// A token carries a refresh token and a few identifiers; anything longer was not sealed here.
const MAX_TOKEN_LENGTH = 4096;

const sessionSchema = z.strictObject({
  /** The SFCC basket ID. */
  b: z.string().min(1),
  /** The basket's currency, when the market named one. */
  c: z.string().optional(),
  /** When the token stops opening, in seconds since the epoch. */
  e: z.number().int(),
  /** The market the basket was created for: country and language. */
  m: z.tuple([z.string(), z.string()]),
  /** A checkout's origin: a cart's basket, or one created from line items. */
  o: z.enum(["cart", "lines"]).optional(),
  /** The guest's SLAS refresh token. */
  r: z.string().min(1),
  /** Where a handoff lands. */
  t: z.enum(["cart", "checkout"]).optional(),
});

/** The guest session and basket a token stands for. */
export type SealedSession = z.infer<typeof sessionSchema>;

// The configured secrets, newest first. A token is sealed with the first and opens with either, so a secret can be replaced without ending the carts sealed with the one before.
function readSecrets(): Buffer[] {
  const current = decodeUcpSecret(process.env.UCP_CART_SECRET);
  if (!current) {
    throw new Error(
      `${UCP_SECRET_ENV} must be the base64 of 32 random bytes while the UCP endpoint is on. See .env.example.`,
    );
  }
  const previous = decodeUcpSecret(process.env.UCP_CART_SECRET_PREVIOUS);
  return previous ? [current, previous] : [current];
}

// Each purpose has its own key, so a token sealed for one never opens as another.
function deriveKey(secret: Buffer, purpose: SealPurpose): Buffer {
  return Buffer.from(
    hkdfSync("sha256", secret, Buffer.alloc(0), `vercel-shop/ucp/${purpose}/v1`, KEY_BYTES),
  );
}

// Bound into the seal, so a token opens only on the storefront that issued it even when two share a secret.
function associatedData(purpose: SealPurpose): Buffer {
  return Buffer.from(`${purpose}\n${new URL(shopConfig.site.url).host}`);
}

// AES-256-GCM over the session, as URL-safe text: a version byte, the nonce, the ciphertext, and the tag. The nonce is random unless one is given; a given nonce must come with a session that follows from it, as a cart's checkout does.
export function seal(purpose: SealPurpose, session: SealedSession, nonce?: Buffer): string {
  const [secret] = readSecrets();
  if (!secret) throw new Error("No sealing secret is configured");
  const iv = nonce ?? randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret, purpose), iv);
  cipher.setAAD(associatedData(purpose));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(session), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([
    Buffer.from([FORMAT_VERSION]),
    iv,
    ciphertext,
    cipher.getAuthTag(),
  ]).toString("base64url");
}

/** An opened token: the session, and the nonce it was sealed under. */
export interface OpenedSeal {
  nonce: Buffer;
  session: SealedSession;
}

// The session a token carries. Undefined for anything else: text that was never a token, one that was altered or cut short, one sealed for another purpose, by another storefront, or with another secret, and one past its expiry. The caller cannot tell these apart, and neither can whoever sent it.
export function open(purpose: SealPurpose, token: string | undefined): OpenedSeal | undefined {
  if (!token || token.length > MAX_TOKEN_LENGTH || !/^[\w-]+$/.test(token)) return undefined;
  const bytes = Buffer.from(token, "base64url");
  if (bytes.length <= 1 + NONCE_BYTES + TAG_BYTES || bytes[0] !== FORMAT_VERSION) return undefined;
  const nonce = bytes.subarray(1, 1 + NONCE_BYTES);
  const ciphertext = bytes.subarray(1 + NONCE_BYTES, bytes.length - TAG_BYTES);
  const tag = bytes.subarray(bytes.length - TAG_BYTES);

  for (const secret of readSecrets()) {
    try {
      const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret, purpose), nonce);
      decipher.setAAD(associatedData(purpose));
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      const parsed = sessionSchema.safeParse(JSON.parse(plaintext.toString("utf8")));
      if (!parsed.success || parsed.data.e * 1000 <= Date.now()) return undefined;
      return { nonce: Buffer.from(nonce), session: parsed.data };
    } catch {
      // Not sealed with this secret, or not intact.
    }
  }
  return undefined;
}
