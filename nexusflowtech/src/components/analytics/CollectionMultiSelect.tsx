import { useState, useMemo } from "react";
import { Check, ChevronsUpDown, X, Hash, Users, TrendingUp, BarChart3, Triangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import type { CollectionStats } from "@/hooks/useLatestFloorPrices";

interface CollectionOption {
  address: string;
  name: string;
}

interface CollectionMultiSelectProps {
  collections: CollectionOption[];
  selected: string[];
  onToggle: (address: string) => void;
  onClearAll: () => void;
  collectionStats?: Map<string, CollectionStats>;
}

function formatCompact(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return value.toLocaleString();
}

function formatTon(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(4);
}

function PriceDirectionTriangle({ direction }: { direction: -1 | 0 | 1 }) {
  if (direction === 0) return null;
  if (direction === 1) {
    return <Triangle className="h-2.5 w-2.5 text-green-500 fill-green-500 shrink-0" />;
  }
  return <Triangle className="h-2.5 w-2.5 text-red-500 fill-red-500 rotate-180 shrink-0" />;
}

export function CollectionMultiSelect({
  collections,
  selected,
  onToggle,
  onClearAll,
  collectionStats,
}: CollectionMultiSelectProps) {
  const [open, setOpen] = useState(false);

  // Group collections by marketplace name
  const grouped = useMemo(() => {
    const groups = new Map<string, typeof collections>();
    const sortedAll = [...collections].sort((a, b) => a.name.localeCompare(b.name));
    for (const col of sortedAll) {
      const stats = collectionStats?.get(col.address);
      const group = stats?.marketplaceName || "Other";
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(col);
    }
    // Sort groups alphabetically, but put "Other" last
    const sortedEntries = Array.from(groups.entries()).sort(([a], [b]) => {
      if (a === "Other") return 1;
      if (b === "Other") return -1;
      return a.localeCompare(b);
    });
    return sortedEntries;
  }, [collections, collectionStats]);

  const selectedItems = useMemo(() => {
    const map = new Map(collections.map((c) => [c.address, c.name]));
    return selected.map((addr) => ({
      address: addr,
      name: map.get(addr) || addr.slice(0, 8),
    }));
  }, [selected, collections]);

  return (
    <div className="mt-4">
      <p className="text-xs text-muted-foreground mb-2">NFT Collections</p>
      <div className="space-y-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-7 text-xs border-dashed border-border/60 text-muted-foreground hover:text-foreground gap-1.5"
            >
              <ChevronsUpDown className="h-3 w-3" />
              {selected.length === 0 ? "Select collections…" : "Add more…"}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[280px] p-0" align="start">
            <Command>
              <CommandInput placeholder="Search collections…" className="h-9" />
              <CommandList className="max-h-[300px] overflow-y-auto">
                <CommandEmpty>No collections found.</CommandEmpty>
                {grouped.map(([groupName, groupCollections]) => (
                  <CommandGroup key={groupName} heading={groupName}>
                    {groupCollections.map((col) => {
                      const isSelected = selected.includes(col.address);
                      return (
                        <CommandItem
                          key={col.address}
                          value={`${groupName} ${col.name}`}
                          onSelect={() => onToggle(col.address)}
                          className="cursor-pointer"
                        >
                          <div
                            className={cn(
                              "mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary/50 shrink-0",
                              isSelected
                                ? "bg-primary text-primary-foreground"
                                : "opacity-50"
                            )}
                          >
                            {isSelected && <Check className="h-3 w-3" />}
                          </div>
                          <span className="truncate text-xs">{col.name}</span>
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>

        <div className="flex flex-wrap items-start gap-2">
        {selectedItems.map((item) => {
          const stats = collectionStats?.get(item.address);
          return (
            <div
              key={item.address}
              className="relative rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 min-w-[180px] max-w-[220px]"
            >
              {/* Header: name + close */}
              <div className="flex items-center justify-between gap-1 mb-1.5">
                <span className="text-xs font-medium text-foreground truncate min-w-0 flex-1">
                  {item.name}
                </span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggle(item.address);
                  }}
                  className="shrink-0 rounded-full hover:bg-primary/20 p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>

              {/* Stats grid */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                <div className="flex items-center gap-1">
                  <Hash className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="text-[10px] text-muted-foreground">Items</span>
                  <span className="text-[10px] font-medium text-foreground ml-auto">
                    {formatCompact(stats?.itemsCount)}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Users className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="text-[10px] text-muted-foreground">Holders</span>
                  <span className="text-[10px] font-medium text-foreground ml-auto">
                    {formatCompact(stats?.holdersCount)}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <TrendingUp className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="text-[10px] text-muted-foreground">Floor</span>
                  <span className="text-[10px] font-medium text-primary ml-auto flex items-center gap-0.5">
                    {stats ? (
                      <>
                        <PriceDirectionTriangle direction={stats.priceDirection} />
                        {formatTon(stats.floorPriceTon)}
                      </>
                    ) : "—"}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <BarChart3 className="h-3 w-3 text-muted-foreground shrink-0" />
                  <span className="text-[10px] text-muted-foreground">Vol</span>
                  <span className="text-[10px] font-medium text-foreground ml-auto">
                    {formatTon(stats?.totalVolumeSoldTon)}
                  </span>
                </div>
              </div>

              {/* Marketplace badge */}
              {stats?.marketplaceName && (
                <div className="flex justify-center mt-1.5">
                  <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-accent text-accent-foreground">
                    {stats.marketplaceName}
                  </span>
                </div>
              )}
            </div>
          );
        })}

        {selected.length > 1 && (
          <button
            onClick={() => onClearAll()}
            className="text-[11px] text-muted-foreground hover:text-foreground transition-colors mt-2"
          >
            Clear all
          </button>
        )}
        </div>
      </div>
    </div>
  );
}
