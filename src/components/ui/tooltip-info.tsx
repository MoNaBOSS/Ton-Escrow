import React from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { HelpCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

interface TooltipInfoProps {
  content: string;
  icon?: "help" | "info";
  side?: "top" | "right" | "bottom" | "left";
  className?: string;
}

const TooltipInfo = React.forwardRef<HTMLSpanElement, TooltipInfoProps>(
  ({ content, icon = "info", side = "top", className }, ref) => {
    const Icon = icon === "help" ? HelpCircle : Info;

    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            ref={ref}
            role="button"
            tabIndex={0}
            className={cn(
              "inline-flex items-center justify-center p-1 rounded-full cursor-pointer",
              "text-muted-foreground hover:text-foreground transition-colors",
              "focus:outline-none focus:ring-2 focus:ring-primary/50",
              className
            )}
          >
            <Icon className="h-4 w-4" />
          </span>
        </TooltipTrigger>
        <TooltipContent
          side={side}
          className="max-w-xs bg-popover border-border text-popover-foreground"
        >
          <p className="text-sm">{content}</p>
        </TooltipContent>
      </Tooltip>
    );
  }
);

TooltipInfo.displayName = "TooltipInfo";

export { TooltipInfo };
