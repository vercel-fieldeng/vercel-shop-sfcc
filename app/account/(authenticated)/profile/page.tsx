import { Suspense } from "react";

import { AccountPageHeader } from "@/components/account/page-header";
import { PasswordForm } from "@/components/account/password-form";
import { ProfileForm } from "@/components/account/profile-form";
import { Skeleton } from "@/components/ui/skeleton";
import { getCustomerProfile } from "@/lib/customer/server";

export default function ProfilePage() {
  return (
    <>
      <AccountPageHeader title="Profile" description="Your account information" />
      <Suspense fallback={<ProfileSkeleton />}>
        <ProfileContent />
      </Suspense>
    </>
  );
}

async function ProfileContent() {
  const profile = await getCustomerProfile();
  return (
    <>
      <ProfileForm
        labels={{
          email: "Email",
          firstName: "First name",
          lastName: "Last name",
          profileUpdated: "Profile updated",
          save: "Save",
          signInWith: "You sign in with",
        }}
        profile={profile}
      />
      <section className="grid gap-4 border-t pt-5">
        <h2 className="text-xl">Password</h2>
        <PasswordForm
          labels={{
            currentPassword: "Current password",
            newPassword: "New password (8 characters or more)",
            passwordChanged: "Password changed",
            save: "Change password",
          }}
        />
      </section>
    </>
  );
}

function ProfileSkeleton() {
  return (
    <div className="grid max-w-md gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-9 w-full" />
        </div>
        <div className="grid gap-1.5">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-9 w-full" />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-9 w-full" />
      </div>
      <Skeleton className="h-9 w-24 rounded-lg" />
    </div>
  );
}
