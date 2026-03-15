import { useMemo } from "react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { SkeletonLoader } from "@/components/ui/skeleton-loader";
import { BarChart3 } from "lucide-react";

interface ChartLine {
  dataKey: string;
  name: string;
  color: string;
}

interface AnalyticsChartProps {
  data: Array<Record<string, string | number>>;
  lines: ChartLine[];
  isLoading: boolean;
}

export function AnalyticsChart({ data, lines, isLoading }: AnalyticsChartProps) {
  if (isLoading) {
    return (
      <div className="h-[300px] flex items-center justify-center">
        <SkeletonLoader className="w-full h-full rounded-lg" />
      </div>
    );
  }

  if (lines.length === 0 || data.length === 0) {
    return (
      <div className="h-[300px] flex flex-col items-center justify-center text-muted-foreground">
        <BarChart3 className="h-12 w-12 mb-3 opacity-30" />
        <p className="text-sm">
          {lines.length === 0
            ? "Select a collection or wallet to see the chart"
            : "No data available for the selected timeframe"}
        </p>
      </div>
    );
  }

  return (
    <div className="h-[300px] w-full" style={{ minHeight: 300, minWidth: 0 }}>
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="hsl(220 30% 18% / 0.5)"
            vertical={false}
          />
          <XAxis
            dataKey="date"
            tick={{ fill: "hsl(215 20% 55%)", fontSize: 11 }}
            axisLine={{ stroke: "hsl(220 30% 18%)" }}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: "hsl(215 20% 55%)", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(value) => value >= 1000 ? `${(value / 1000).toFixed(1)}k` : `${value}`}
            width={60}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: "hsl(222 47% 10%)",
              border: "1px solid hsl(220 30% 18% / 0.5)",
              borderRadius: "8px",
              fontSize: "12px",
            }}
            labelStyle={{ color: "hsl(210 40% 98%)" }}
            formatter={(value: number, name: string) => [
              `${value >= 1000 ? (value / 1000).toFixed(2) + "k" : value.toFixed(4)} TON`,
              name,
            ]}
          />
          {lines.length > 1 && (
            <Legend
              wrapperStyle={{ fontSize: "11px", paddingTop: "8px" }}
            />
          )}
          {lines.map((line) => (
            <Line
              key={line.dataKey}
              type="monotone"
              dataKey={line.dataKey}
              name={line.name}
              stroke={line.color}
              strokeWidth={2}
              dot={{ r: 3, fill: line.color }}
              activeDot={{ r: 5, fill: line.color }}
              connectNulls
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
