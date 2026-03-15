import { useAdminSettings } from "@/hooks/useAdminSettings";
import { Megaphone, X } from "lucide-react";
import { useState } from "react";

export function AnnouncementBanner() {
  const { settings, isLoading } = useAdminSettings();
  const [dismissed, setDismissed] = useState(false);

  if (isLoading || !settings.announcement_active || !settings.announcement_text || dismissed) {
    return null;
  }

  return (
    <div className="w-full bg-primary/10 border-b border-primary/20 px-4 py-2">
      <div className="container flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm">
          <Megaphone className="h-4 w-4 text-primary flex-shrink-0" />
          <span className="text-foreground">{settings.announcement_text}</span>
        </div>
        <button
          onClick={() => setDismissed(true)}
          className="text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
