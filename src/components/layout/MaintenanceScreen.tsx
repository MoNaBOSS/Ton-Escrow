import { Wrench } from "lucide-react";

export function MaintenanceScreen() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center space-y-4 p-8 max-w-md">
        <div className="mx-auto w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
          <Wrench className="h-8 w-8 text-primary" />
        </div>
        <h1 className="text-2xl font-bold">Under Maintenance</h1>
        <p className="text-muted-foreground">
          NexusFlow is currently undergoing scheduled maintenance. We'll be back shortly.
        </p>
        <p className="text-xs text-muted-foreground">
          Please check back in a few minutes.
        </p>
      </div>
    </div>
  );
}
