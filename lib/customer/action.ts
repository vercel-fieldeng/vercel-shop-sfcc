"use server";

import { randomUUID } from "node:crypto";

import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { z } from "zod";

import { isBotRequest } from "@/lib/botid/server";
import { CART_COOKIE, CART_COOKIE_MAX_AGE_SECONDS, readCartCookie } from "@/lib/cart/cookie";
import { shopConfig } from "@/lib/config";
import { toSafeReturnPath } from "@/lib/customer";
import { getCustomerSession } from "@/lib/customer/server";
import type { AccountActionResult, CustomerAddressInput, SignInState } from "@/lib/customer/types";
import { SfccRequestError } from "@/lib/sfcc/client/server";
import { fetchBasket, restoreCustomerBasket } from "@/lib/sfcc/operations/baskets/server";
import {
  createCustomerAddress,
  deleteCustomerAddress,
  registerCustomer,
  updateCustomer,
  updateCustomerAddress,
  updateCustomerPassword,
} from "@/lib/sfcc/operations/customers/server";
import { getShopperSession, type ShopperCookie, signInShopper } from "@/lib/sfcc/shopper/server";
import { toSfccAddressFields } from "@/lib/sfcc/transforms/customer";
import type { SfccBasket } from "@/lib/sfcc/types";

const MAX_FIELD_LENGTH = 200;
const MAX_NAME_LENGTH = 100;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_LENGTH = 128;

const SIGNED_OUT: AccountActionResult = { error: "Sign in to continue.", success: false };

// SLAS takes the login and password as Basic credentials, where a colon ends the login.
const EMAIL = z
  .string()
  .trim()
  .max(MAX_FIELD_LENGTH)
  .pipe(z.email("Enter an email address."))
  .refine((value) => !value.includes(":"), "Enter an email address.");

const NEW_PASSWORD = z
  .string()
  .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters.`)
  .max(MAX_PASSWORD_LENGTH, `Use at most ${MAX_PASSWORD_LENGTH} characters.`);

const NAME = (label: string) => z.string().trim().min(1, `Enter ${label}.`).max(MAX_NAME_LENGTH);

const SIGN_IN_INPUT = z.object({
  email: EMAIL,
  next: z.string().max(2000).optional(),
  password: z.string().min(1, "Enter your password.").max(MAX_PASSWORD_LENGTH),
});

const REGISTER_INPUT = z.object({
  email: EMAIL,
  firstName: NAME("a first name"),
  lastName: NAME("a last name"),
  next: z.string().max(2000).optional(),
  password: NEW_PASSWORD,
});

const ADDRESS_VALUE = z.string().max(MAX_FIELD_LENGTH).optional();

const ADDRESS_INPUT = z.strictObject({
  address1: ADDRESS_VALUE,
  address2: ADDRESS_VALUE,
  city: ADDRESS_VALUE,
  company: ADDRESS_VALUE,
  countryCode: ADDRESS_VALUE,
  firstName: ADDRESS_VALUE,
  lastName: ADDRESS_VALUE,
  phone: ADDRESS_VALUE,
  postalCode: ADDRESS_VALUE,
  stateCode: ADDRESS_VALUE,
} satisfies Partial<Record<keyof CustomerAddressInput, typeof ADDRESS_VALUE>>);

const ADDRESS_ID = z.string().min(1).max(MAX_FIELD_LENGTH);

const CREATE_ADDRESS_INPUT = z.strictObject({ address: ADDRESS_INPUT, isDefault: z.boolean() });

const UPDATE_ADDRESS_INPUT = z.strictObject({
  address: ADDRESS_INPUT,
  addressId: ADDRESS_ID,
  isDefault: z.boolean(),
});

const PROFILE_INPUT = z.strictObject({
  email: EMAIL,
  firstName: z.string().trim().max(MAX_NAME_LENGTH),
  lastName: NAME("a last name"),
});

const PASSWORD_INPUT = z.strictObject({
  currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
  password: NEW_PASSWORD,
});

const UPPERCASE_FIELDS = new Set<keyof CustomerAddressInput>(["countryCode", "stateCode"]);

function toFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? "");
    if (field && !fieldErrors[field]) fieldErrors[field] = issue.message;
  }
  return fieldErrors;
}

// Never the error itself: a failed request could carry what the shopper typed.
function logFailure(what: string, error: unknown): void {
  console.error(`${what}:`, error instanceof Error ? error.message : "unknown error");
}

async function storeShopperCookies(shopperCookies: ShopperCookie[]): Promise<void> {
  const store = await cookies();
  for (const { maxAge, name, value } of shopperCookies) {
    store.set({
      httpOnly: true,
      maxAge,
      name,
      path: "/",
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      value,
    });
  }
}

// The cart cookie as the cart route writes it.
async function storeCartCookie(basketId: string | undefined): Promise<void> {
  const store = await cookies();
  if (!basketId) {
    store.delete(CART_COOKIE);
    return;
  }
  store.set({
    httpOnly: true,
    maxAge: CART_COOKIE_MAX_AGE_SECONDS,
    name: CART_COOKIE,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    value: basketId,
  });
}

// The basket in the cart cookie, when it is a guest's: what a customer brings with them by signing in.
async function readGuestBasket(cookieHeader: string | null): Promise<SfccBasket | undefined> {
  const basketId = readCartCookie(cookieHeader);
  if (!basketId) return undefined;
  const guest = await getShopperSession(cookieHeader);
  return guest && !guest.customerId ? fetchBasket(guest.accessToken, basketId) : undefined;
}

// Signs the customer in, stores their tokens, and points the cart at their basket: the one saved on the account, with what they added as a guest. False when the login or password is refused.
async function startCustomerSession(credentials: {
  login: string;
  password: string;
}): Promise<boolean> {
  const cookieHeader = (await headers()).get("cookie");
  // Read before the sign-in: afterwards the guest's token is replaced and their basket answers only to a transfer.
  const guestBasket = await readGuestBasket(cookieHeader).catch(() => undefined);
  const session = await signInShopper(cookieHeader, credentials);
  if (!session) return false;
  await storeShopperCookies(session.cookies);

  try {
    const basket = session.customerId
      ? await restoreCustomerBasket(session.accessToken, session.customerId, guestBasket)
      : undefined;
    await storeCartCookie(basket?.basketId);
  } catch (error) {
    // Signed in all the same; the cart cookie stays as it was and an unreachable basket reads as an empty cart.
    logFailure("Restoring the customer's cart failed", error);
  }
  return true;
}

export async function signInAction(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const parsed = SIGN_IN_INPUT.safeParse(Object.fromEntries(formData));
  if (!shopConfig.auth.isEnabled || !parsed.success) {
    // A malformed email or missing password gets the same answer as a wrong one.
    return { message: "Incorrect email or password.", status: "error" };
  }
  // A refused request gets the answer a wrong password gets, before SFCC sees it.
  if (await isBotRequest("sign-in")) {
    return { message: "Incorrect email or password.", status: "error" };
  }
  const { email, next, password } = parsed.data;

  try {
    if (!(await startCustomerSession({ login: email, password }))) {
      return { message: "Incorrect email or password.", status: "error" };
    }
  } catch (error) {
    logFailure("Sign-in failed", error);
    return { message: "We couldn't sign you in. Please try again.", status: "error" };
  }
  return { next: toSafeReturnPath(next), status: "signed-in" };
}

export async function registerAction(
  _previous: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const parsed = REGISTER_INPUT.safeParse(Object.fromEntries(formData));
  if (!shopConfig.auth.isEnabled || !parsed.success) {
    return {
      fieldErrors: parsed.success ? undefined : toFieldErrors(parsed.error),
      message: "Check the highlighted fields.",
      status: "error",
    };
  }
  if (await isBotRequest("registration")) {
    return { message: "We couldn't create your account. Please try again.", status: "error" };
  }
  const { email, firstName, lastName, next, password } = parsed.data;

  try {
    // Registering takes a shopper token; the guest's own keeps their session, and with it their cart.
    const guest = await getShopperSession((await headers()).get("cookie"), { create: true });
    await storeShopperCookies(guest.cookies);
    await registerCustomer(guest.accessToken, { email, firstName, lastName, password });
    if (!(await startCustomerSession({ login: email, password }))) {
      return { message: "Your account was created. Sign in to continue.", status: "error" };
    }
  } catch (error) {
    if (isLoginInUse(error)) {
      return {
        fieldErrors: { email: "An account with this email already exists." },
        message: "An account with this email already exists. Sign in instead.",
        status: "error",
      };
    }
    logFailure("Registration failed", error);
    return { message: "We couldn't create your account. Please try again.", status: "error" };
  }
  return { next: toSafeReturnPath(next), status: "signed-in" };
}

// SFCC's published examples give no error for a login that is taken. Its reference storefront recognizes the refusal by this type and this sentence, so both are accepted.
function isLoginInUse(error: unknown): boolean {
  return (
    error instanceof SfccRequestError &&
    error.status === 400 &&
    (error.type === "login-already-in-use" || /login is already in use/i.test(error.detail ?? ""))
  );
}

function buildAddressInput(raw: z.infer<typeof ADDRESS_INPUT>): CustomerAddressInput {
  const input: CustomerAddressInput = {};

  for (const field of ADDRESS_INPUT.keyof().options) {
    const value = raw[field]?.trim();
    if (!value) continue;
    input[field] = UPPERCASE_FIELDS.has(field) ? value.toUpperCase() : value;
  }

  return input;
}

function validateAddress(input: CustomerAddressInput): AccountActionResult | null {
  const missing = (field: keyof CustomerAddressInput, error: string): AccountActionResult => ({
    error,
    fieldErrors: { [field]: error },
    success: false,
  });
  if (!input.lastName) return missing("lastName", "Last name is required");
  if (!input.address1) return missing("address1", "Address is required");
  if (!input.city) return missing("city", "City is required");
  if (!input.countryCode) return missing("countryCode", "Country is required");
  return null;
}

async function runCustomerMutation(
  mutate: (session: { accessToken: string; customerId: string }) => Promise<unknown>,
  failureMessage: string,
  // What to tell the shopper about a refusal that is theirs to fix. Asked first, because SFCC also answers some of those with a 401.
  explainRefusal?: (error: SfccRequestError) => string | undefined,
): Promise<AccountActionResult> {
  const session = await getCustomerSession();
  if (!session) return SIGNED_OUT;
  try {
    await mutate(session);
    refresh();
    return { success: true };
  } catch (error) {
    const refusal = error instanceof SfccRequestError ? explainRefusal?.(error) : undefined;
    if (refusal) return { error: refusal, success: false };
    // SFCC answers an expired token with a 401 and a customer who no longer exists with a 404 of type `customer-not-found`.
    if (
      error instanceof SfccRequestError &&
      (error.status === 401 || error.type === "customer-not-found")
    ) {
      return SIGNED_OUT;
    }
    logFailure(failureMessage, error);
    return { error: failureMessage, success: false };
  }
}

// SFCC's published examples give no error for a wrong current password. Its reference storefront's fixture is a 401 of type `update-password` whose detail names the current password, so either is accepted; any other 401 is an expired token.
function explainPasswordRefusal(error: SfccRequestError): string | undefined {
  if (error.type === "update-password" || /current password/i.test(error.detail ?? "")) {
    return "The current password is incorrect.";
  }
  if (error.status === 403) return "This account's password cannot be changed.";
  return undefined;
}

export async function createAddressAction(
  address: CustomerAddressInput,
  isDefault: boolean,
): Promise<AccountActionResult> {
  const parsed = CREATE_ADDRESS_INPUT.safeParse({ address, isDefault });
  if (!parsed.success) return { error: "Invalid address", success: false };

  const input = buildAddressInput(parsed.data.address);
  const invalid = validateAddress(input);
  if (invalid) return invalid;

  return runCustomerMutation(
    ({ accessToken, customerId }) =>
      createCustomerAddress(accessToken, customerId, {
        ...toSfccAddressFields(input),
        // SFCC names each address in the customer's book; the shopper never sees the name.
        addressId: randomUUID(),
        preferred: parsed.data.isDefault,
      }),
    "Failed to create address",
  );
}

export async function updateAddressAction(
  addressId: string,
  address: CustomerAddressInput,
  isDefault: boolean,
): Promise<AccountActionResult> {
  const parsed = UPDATE_ADDRESS_INPUT.safeParse({ address, addressId, isDefault });
  if (!parsed.success) return { error: "Invalid address", success: false };

  const input = buildAddressInput(parsed.data.address);
  const invalid = validateAddress(input);
  if (invalid) return invalid;

  return runCustomerMutation(
    ({ accessToken, customerId }) =>
      updateCustomerAddress(accessToken, customerId, parsed.data.addressId, {
        ...toSfccAddressFields(input),
        preferred: parsed.data.isDefault,
      }),
    "Failed to update address",
  );
}

export async function deleteAddressAction(addressId: string): Promise<AccountActionResult> {
  const parsed = ADDRESS_ID.safeParse(addressId);
  if (!parsed.success) return { error: "Invalid address ID", success: false };

  return runCustomerMutation(
    ({ accessToken, customerId }) => deleteCustomerAddress(accessToken, customerId, parsed.data),
    "Failed to delete address",
  );
}

export async function updateProfileAction(
  profile: z.input<typeof PROFILE_INPUT>,
): Promise<AccountActionResult> {
  const parsed = PROFILE_INPUT.safeParse(profile);
  if (!parsed.success) {
    const fieldErrors = toFieldErrors(parsed.error);
    return {
      error: Object.values(fieldErrors)[0] ?? "Invalid profile",
      fieldErrors,
      success: false,
    };
  }
  const { email, firstName, lastName } = parsed.data;

  return runCustomerMutation(
    ({ accessToken, customerId }) =>
      updateCustomer(accessToken, customerId, { email, firstName, lastName }),
    "Failed to update profile",
  );
}

export async function changePasswordAction(
  passwords: z.input<typeof PASSWORD_INPUT>,
): Promise<AccountActionResult> {
  const parsed = PASSWORD_INPUT.safeParse(passwords);
  if (!parsed.success) {
    const fieldErrors = toFieldErrors(parsed.error);
    return {
      error: fieldErrors.password ?? "Enter your current password and a new one.",
      fieldErrors,
      success: false,
    };
  }
  if (await isBotRequest("a password change")) {
    return { error: "Failed to change password", success: false };
  }

  return runCustomerMutation(
    ({ accessToken, customerId }) => updateCustomerPassword(accessToken, customerId, parsed.data),
    "Failed to change password",
    explainPasswordRefusal,
  );
}
