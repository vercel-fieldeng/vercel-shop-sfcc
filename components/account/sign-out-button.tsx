import { Button } from "@/components/ui/button";
import { SIGN_OUT_PATH } from "@/lib/customer";

export function SignOutButton() {
  return (
    <form action={SIGN_OUT_PATH} method="post">
      <Button className="w-full" size="sm" type="submit" variant="outline">
        Sign out
      </Button>
    </form>
  );
}
