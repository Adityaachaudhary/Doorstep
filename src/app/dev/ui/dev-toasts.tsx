"use client";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

export function DevToasts() {
  const { toast } = useToast();
  return (
    <div className="flex gap-3">
      <Button variant="secondary" onClick={() => toast("Draft approved")}>
        Success toast
      </Button>
      <Button
        variant="secondary"
        onClick={() => toast("Your Gmail connection expired. Reconnect Gmail to send this email.", "error")}
      >
        Error toast
      </Button>
    </div>
  );
}
