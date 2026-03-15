import { useState, useMemo, useCallback } from "react";
import { Check, ChevronsUpDown, Store, Sticker, X } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { CollectionInfo } from "@/lib/nftSort";

interface NftCollectionFiltersProps {
  marketplaces: string[];
  collections: CollectionInfo[];
  selectedMarketplaces: string[];
  selectedCollections: string[];
  onMarketplacesChange: (v: string[]) => void;
  onCollectionsChange: (v: string[]) => void;
}

export function NftCollectionFilters({
  marketplaces,
  collections,
  selectedMarketplaces,
  selectedCollections,
  onMarketplacesChange,
  onCollectionsChange,
}: NftCollectionFiltersProps) {
  const [mpOpen, setMpOpen] = useState(false);
  const [colOpen, setColOpen] = useState(false);

  const toggleMarketplace = useCallback(
    (mp: string) => {
      const next = selectedMarketplaces.includes(mp)
        ? selectedMarketplaces.filter((m) => m !== mp)
        : [...selectedMarketplaces, mp];
      onMarketplacesChange(next);
      // Clear collection filter entries that no longer belong to selected marketplaces
      if (next.length > 0) {
        const validCols = collections
          .filter((c) => next.includes(c.marketplace))
          .map((c) => c.address);
        const validSet = new Set(validCols);
        const cleaned = selectedCollections.filter((a) => validSet.has(a));
        if (cleaned.length !== selectedCollections.length) {
          onCollectionsChange(cleaned);
        }
      }
    },
    [selectedMarketplaces, onMarketplacesChange, collections, selectedCollections, onCollectionsChange]
  );

  const toggleCollection = useCallback(
    (addr: string) => {
      const next = selectedCollections.includes(addr)
        ? selectedCollections.filter((a) => a !== addr)
        : [...selectedCollections, addr];
      onCollectionsChange(next);
    },
    [selectedCollections, onCollectionsChange]
  );

  // Filter collections based on selected marketplaces
  const filteredCollections = useMemo(() => {
    if (selectedMarketplaces.length === 0) return collections;
    return collections.filter((c) => selectedMarketplaces.includes(c.marketplace));
  }, [collections, selectedMarketplaces]);

  // Group collections by marketplace when multiple marketplaces are in play
  const useGroups = useMemo(() => {
    const uniqueMps = new Set(filteredCollections.map((c) => c.marketplace));
    return uniqueMps.size > 1;
  }, [filteredCollections]);

  const groupedCollections = useMemo(() => {
    if (!useGroups) return null;
    const groups = new Map<string, typeof filteredCollections>();
    for (const col of filteredCollections) {
      if (!groups.has(col.marketplace)) groups.set(col.marketplace, []);
      groups.get(col.marketplace)!.push(col);
    }
    // Sort groups, "Other" last
    return Array.from(groups.entries()).sort(([a], [b]) => {
      if (a === "Other") return 1;
      if (b === "Other") return -1;
      return a.localeCompare(b);
    });
  }, [filteredCollections, useGroups]);

  // Compute marketplace asset counts from collections
  const mpCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const col of collections) {
      counts.set(col.marketplace, (counts.get(col.marketplace) || 0) + col.count);
    }
    return counts;
  }, [collections]);

  const renderCollectionItem = useCallback((col: CollectionInfo) => {
    const isSelected = selectedCollections.includes(col.address);
    return (
      <CommandItem
        key={col.address}
        value={`${col.marketplace} ${col.name}`}
        onSelect={() => toggleCollection(col.address)}
        className="cursor-pointer text-xs"
      >
        <div
          className={cn(
            "mr-2 flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-primary/50 shrink-0",
            isSelected ? "bg-primary text-primary-foreground" : "opacity-50"
          )}
        >
          {isSelected && <Check className="h-2.5 w-2.5" />}
        </div>
        <span className="truncate">{col.name}</span>
        <span className="ml-auto text-[10px] text-muted-foreground shrink-0">{col.count}</span>
      </CommandItem>
    );
  }, [selectedCollections, toggleCollection]);

  const mpLabel = selectedMarketplaces.length === 0
    ? "All"
    : selectedMarketplaces.length === 1
      ? selectedMarketplaces[0]
      : `${selectedMarketplaces.length} selected`;

  const colLabel = selectedCollections.length === 0
    ? "All"
    : selectedCollections.length === 1
      ? collections.find((c) => c.address === selectedCollections[0])?.name || "1 selected"
      : `${selectedCollections.length} selected`;

  if (marketplaces.length === 0 && collections.length === 0) return null;

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {/* Marketplace multi-select */}
      {marketplaces.length >= 1 && (
        <Popover open={mpOpen} onOpenChange={setMpOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[10px] px-2 py-0 border-border/50 bg-background/50 gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Store className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className="truncate max-w-[80px]">{mpLabel}</span>
              <ChevronsUpDown className="h-2.5 w-2.5 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[180px] p-0" align="start" onClick={(e) => e.stopPropagation()}>
            <Command>
              <CommandList className="max-h-[200px]">
                <CommandGroup>
                  {marketplaces.map((mp) => {
                    const isSelected = selectedMarketplaces.includes(mp);
                    return (
                      <CommandItem
                        key={mp}
                        value={mp}
                        onSelect={() => toggleMarketplace(mp)}
                        className="cursor-pointer text-xs"
                      >
                        <div
                          className={cn(
                            "mr-2 flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-primary/50 shrink-0",
                            isSelected ? "bg-primary text-primary-foreground" : "opacity-50"
                          )}
                        >
                          {isSelected && <Check className="h-2.5 w-2.5" />}
                        </div>
                        <span className="truncate">{mp}</span>
                        <span className="ml-auto text-[10px] text-muted-foreground shrink-0">{mpCounts.get(mp) || 0}</span>
                      </CommandItem>
                    );
                  })}
                </CommandGroup>
              </CommandList>
            </Command>
            {selectedMarketplaces.length > 0 && (
              <div className="border-t border-border p-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-full text-[10px] text-muted-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    onMarketplacesChange([]);
                    onCollectionsChange([]);
                  }}
                >
                  <X className="h-2.5 w-2.5 mr-1" />
                  Clear
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>
      )}

      {/* Collection multi-select */}
      {filteredCollections.length >= 1 && (
        <Popover open={colOpen} onOpenChange={setColOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="h-6 text-[10px] px-2 py-0 border-border/50 bg-background/50 gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <Sticker className="h-3 w-3 shrink-0 text-muted-foreground" />
              <span className="truncate max-w-[80px]">{colLabel}</span>
              <ChevronsUpDown className="h-2.5 w-2.5 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-[220px] p-0" align="start" onClick={(e) => e.stopPropagation()}>
            <Command>
              <CommandInput placeholder="Search collections…" className="h-8 text-xs" />
              <CommandList className="max-h-[250px]">
                <CommandEmpty className="text-xs py-2">No collections found.</CommandEmpty>
                {groupedCollections ? (
                  groupedCollections.map(([mpName, cols]) => (
                    <CommandGroup key={mpName} heading={mpName}>
                      {cols.map((col) => renderCollectionItem(col))}
                    </CommandGroup>
                  ))
                ) : (
                  <CommandGroup>
                    {filteredCollections.map((col) => renderCollectionItem(col))}
                  </CommandGroup>
                )}
              </CommandList>
            </Command>
            {selectedCollections.length > 0 && (
              <div className="border-t border-border p-1">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-full text-[10px] text-muted-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCollectionsChange([]);
                  }}
                >
                  <X className="h-2.5 w-2.5 mr-1" />
                  Clear
                </Button>
              </div>
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}
