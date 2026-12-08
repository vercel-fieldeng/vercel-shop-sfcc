// The secret that seals UCP cart, checkout, and handoff tokens, and the one before it while it is being replaced.
export const UCP_SECRET_ENV = "UCP_CART_SECRET";
export const UCP_SECRET_PREVIOUS_ENV = "UCP_CART_SECRET_PREVIOUS";

const KEY_BYTES = 32;

// The AES-256 key a secret holds: the base64 of 32 bytes. Undefined for anything else.
export function decodeUcpSecret(value: string | undefined): Buffer | undefined {
  if (!value) return undefined;
  const key = Buffer.from(value.trim(), "base64");
  return key.length === KEY_BYTES ? key : undefined;
}
