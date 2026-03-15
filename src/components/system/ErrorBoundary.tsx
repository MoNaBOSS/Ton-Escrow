import React, { ReactNode } from "react";
import { Button } from "@/components/ui/button";

type ErrorBoundaryProps = {
  children: ReactNode;
  fallback?: ReactNode;
  onError?: (error: unknown, info: React.ErrorInfo) => void;
};

type ErrorBoundaryState = {
  hasError: boolean;
};

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    this.props.onError?.(error, info);
    console.error("ErrorBoundary caught error:", error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        this.props.fallback ?? (
          <div className="min-h-screen flex items-center justify-center p-6">
            <div className="w-full max-w-md glass-card rounded-xl p-6 text-center">
              <h1 className="font-display text-xl font-semibold">Something went wrong</h1>
              <p className="text-sm text-muted-foreground mt-2">
                The app hit an unexpected error. Please reload the page.
              </p>
              <div className="mt-5 flex justify-center">
                <Button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="glow-effect"
                >
                  Reload
                </Button>
              </div>
            </div>
          </div>
        )
      );
    }

    return this.props.children;
  }
}
