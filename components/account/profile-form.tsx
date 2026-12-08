"use client";

import { Loader2 } from "lucide-react";
import { type FormEvent, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateProfileAction } from "@/lib/customer/action";
import type { CustomerProfile } from "@/lib/customer/types";

interface ProfileFormLabels {
  email: string;
  firstName: string;
  lastName: string;
  profileUpdated: string;
  save: string;
  /** Leads the note that names the sign-in email once it differs from the contact email. */
  signInWith: string;
}

export function ProfileForm({
  labels,
  profile,
}: {
  labels: ProfileFormLabels;
  profile: CustomerProfile;
}) {
  const [firstName, setFirstName] = useState(profile.firstName ?? "");
  const [lastName, setLastName] = useState(profile.lastName ?? "");
  const [email, setEmail] = useState(profile.email);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);

    startTransition(async () => {
      const result = await updateProfileAction({ email, firstName, lastName });
      if (result.success) {
        setSaved(true);
      } else {
        setError(result.error ?? null);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor="firstName">{labels.firstName}</Label>
          <Input
            id="firstName"
            name="firstName"
            value={firstName}
            onChange={(event) => {
              setFirstName(event.target.value);
              setSaved(false);
            }}
            autoComplete="given-name"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="lastName">{labels.lastName}</Label>
          <Input
            id="lastName"
            name="lastName"
            value={lastName}
            onChange={(event) => {
              setLastName(event.target.value);
              setSaved(false);
            }}
            autoComplete="family-name"
            required
          />
        </div>
      </div>

      <div className="grid gap-1.5">
        <Label htmlFor="email">{labels.email}</Label>
        <Input
          id="email"
          name="email"
          type="email"
          value={email}
          onChange={(event) => {
            setEmail(event.target.value);
            setSaved(false);
          }}
          autoComplete="email"
          required
        />
        {profile.login && profile.login !== profile.email ? (
          <p className="text-xs text-muted-foreground">
            {labels.signInWith} {profile.login}
          </p>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={isPending}>
          {isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : labels.save}
        </Button>
        {saved ? (
          <span className="text-sm text-muted-foreground">{labels.profileUpdated}</span>
        ) : null}
      </div>
    </form>
  );
}
