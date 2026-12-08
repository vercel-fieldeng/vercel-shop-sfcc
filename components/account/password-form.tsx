"use client";

import { Loader2 } from "lucide-react";
import { type FormEvent, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { changePasswordAction } from "@/lib/customer/action";

interface PasswordFormLabels {
  currentPassword: string;
  newPassword: string;
  passwordChanged: string;
  save: string;
}

export function PasswordForm({ labels }: { labels: PasswordFormLabels }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaved(false);

    startTransition(async () => {
      const result = await changePasswordAction({ currentPassword, password });
      if (result.success) {
        setCurrentPassword("");
        setPassword("");
        setSaved(true);
      } else {
        setError(result.error ?? null);
      }
    });
  };

  return (
    <form onSubmit={handleSubmit} className="grid max-w-md gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="currentPassword">{labels.currentPassword}</Label>
        <Input
          id="currentPassword"
          name="currentPassword"
          type="password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          autoComplete="current-password"
          required
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="newPassword">{labels.newPassword}</Label>
        <Input
          id="newPassword"
          name="newPassword"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          minLength={8}
          required
        />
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
          <span className="text-sm text-muted-foreground">{labels.passwordChanged}</span>
        ) : null}
      </div>
    </form>
  );
}
