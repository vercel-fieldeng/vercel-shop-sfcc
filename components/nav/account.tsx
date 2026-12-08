import { UserRoundCheckIcon, UserRoundIcon } from "lucide-react";

import { Link } from "@/components/ui/link";
import { SIGN_IN_PATH } from "@/lib/customer";
import { isCustomerLoggedIn } from "@/lib/customer/server";

export async function NavAccount() {
  const loggedIn = await isCustomerLoggedIn();
  if (!loggedIn) {
    return (
      <Link
        href={SIGN_IN_PATH}
        className="flex items-center justify-center text-foreground hover:text-foreground/80 transition-colors"
      >
        <UserRoundIcon className="size-5" />
        <span className="sr-only">Sign in</span>
      </Link>
    );
  }
  return (
    <Link
      href="/account"
      className="flex items-center justify-center text-foreground hover:text-foreground/80 transition-colors"
    >
      <UserRoundCheckIcon className="size-5" />
      <span className="sr-only">Account</span>
    </Link>
  );
}

export function NavAccountFallback() {
  return (
    <span className="flex items-center justify-center text-foreground">
      <UserRoundIcon className="size-5" />
    </span>
  );
}
