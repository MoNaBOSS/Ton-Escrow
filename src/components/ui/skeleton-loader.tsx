import React from "react";
import { cn } from "@/lib/utils";

interface SkeletonLoaderProps {
  className?: string;
  variant?: "default" | "card" | "avatar" | "text" | "button";
}

const SkeletonLoader = React.forwardRef<HTMLDivElement, SkeletonLoaderProps>(
  ({ className, variant = "default" }, ref) => {
    const variants = {
      default: "h-4 w-full",
      card: "h-40 w-full rounded-xl",
      avatar: "h-12 w-12 rounded-full",
      text: "h-4 w-3/4",
      button: "h-10 w-24 rounded-lg",
    };

    return (
      <div
        ref={ref}
        className={cn(
          "relative overflow-hidden bg-muted rounded-md",
          "before:absolute before:inset-0 before:-translate-x-full",
          "before:animate-shimmer before:bg-shimmer before:bg-[length:200%_100%]",
          variants[variant],
          className
        )}
      />
    );
  }
);

SkeletonLoader.displayName = "SkeletonLoader";

const CardSkeleton = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  (props, ref) => {
    return (
      <div ref={ref} className="glass-card p-6 space-y-4" {...props}>
        <div className="flex items-center space-x-4">
          <SkeletonLoader variant="avatar" />
          <div className="space-y-2 flex-1">
            <SkeletonLoader className="h-4 w-1/3" />
            <SkeletonLoader className="h-3 w-1/4" />
          </div>
        </div>
        <SkeletonLoader className="h-20 w-full rounded-lg" />
        <div className="flex space-x-2">
          <SkeletonLoader variant="button" />
          <SkeletonLoader variant="button" />
        </div>
      </div>
    );
  }
);

CardSkeleton.displayName = "CardSkeleton";

interface NFTGridSkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  count?: number;
}

const NFTGridSkeleton = React.forwardRef<HTMLDivElement, NFTGridSkeletonProps>(
  ({ count = 6, ...props }, ref) => {
    return (
      <div ref={ref} className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4" {...props}>
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="glass-card p-3 space-y-3">
            <SkeletonLoader className="h-40 w-full rounded-lg" />
            <SkeletonLoader className="h-4 w-3/4" />
            <SkeletonLoader className="h-3 w-1/2" />
          </div>
        ))}
      </div>
    );
  }
);

NFTGridSkeleton.displayName = "NFTGridSkeleton";

interface WalletListSkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  count?: number;
}

const WalletListSkeleton = React.forwardRef<HTMLDivElement, WalletListSkeletonProps>(
  ({ count = 3, ...props }, ref) => {
    return (
      <div ref={ref} className="space-y-3" {...props}>
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="glass-card p-4 flex items-center space-x-4">
            <SkeletonLoader variant="avatar" />
            <div className="flex-1 space-y-2">
              <SkeletonLoader className="h-4 w-1/3" />
              <SkeletonLoader className="h-3 w-1/2" />
            </div>
            <SkeletonLoader variant="button" />
          </div>
        ))}
      </div>
    );
  }
);

WalletListSkeleton.displayName = "WalletListSkeleton";

export { SkeletonLoader, CardSkeleton, NFTGridSkeleton, WalletListSkeleton };
