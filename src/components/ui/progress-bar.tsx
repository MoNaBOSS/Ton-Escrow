import React from "react";
import { cn } from "@/lib/utils";
import { motion } from "framer-motion";

interface ProgressBarProps {
  progress: number;
  label?: string;
  showPercentage?: boolean;
  className?: string;
  size?: "sm" | "md" | "lg";
}

const ProgressBar = React.forwardRef<HTMLDivElement, ProgressBarProps>(
  ({ progress, label, showPercentage = true, className, size = "md" }, ref) => {
    const clampedProgress = Math.min(Math.max(progress, 0), 100);
    
    const sizes = {
      sm: "h-1.5",
      md: "h-2.5",
      lg: "h-4",
    };

    return (
      <div ref={ref} className={cn("w-full", className)}>
        {(label || showPercentage) && (
          <div className="flex justify-between items-center mb-2">
            {label && (
              <span className="text-sm text-muted-foreground">{label}</span>
            )}
            {showPercentage && (
              <span className="text-sm font-medium text-foreground">
                {Math.round(clampedProgress)}%
              </span>
            )}
          </div>
        )}
        <div
          className={cn(
            "w-full bg-muted rounded-full overflow-hidden",
            sizes[size]
          )}
        >
          <motion.div
            className="h-full rounded-full"
            style={{
              background: "var(--gradient-primary)",
            }}
            initial={{ width: 0 }}
            animate={{ width: `${clampedProgress}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          />
        </div>
      </div>
    );
  }
);

ProgressBar.displayName = "ProgressBar";

interface LoadingOverlayProps {
  isVisible: boolean;
  message?: string;
  progress?: number;
}

const LoadingOverlay = React.forwardRef<HTMLDivElement, LoadingOverlayProps>(
  ({ isVisible, message = "Loading...", progress }, ref) => {
    if (!isVisible) return null;

    return (
      <motion.div
        ref={ref}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm"
      >
        <div className="glass-card p-8 rounded-2xl max-w-sm w-full mx-4 text-center space-y-4">
          <div className="relative w-16 h-16 mx-auto">
            <motion.div
              className="absolute inset-0 rounded-full border-2 border-primary/30"
              style={{ borderTopColor: "hsl(var(--primary))" }}
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
            />
            <div className="absolute inset-2 rounded-full bg-gradient-to-br from-primary/20 to-accent/20" />
          </div>
          <p className="text-foreground font-medium">{message}</p>
          {progress !== undefined && (
            <ProgressBar progress={progress} size="sm" />
          )}
        </div>
      </motion.div>
    );
  }
);

LoadingOverlay.displayName = "LoadingOverlay";

export { ProgressBar, LoadingOverlay };
