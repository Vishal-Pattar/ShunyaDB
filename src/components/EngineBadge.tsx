import type { DatabaseEngine } from "@/bindings";
import { Badge } from "@/components/ui/badge";

const ENGINE_BADGE_STYLES: Record<DatabaseEngine, { label: string; className: string }> = {
  mongoDb: {
    label: "MongoDB",
    className: "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
  },
  postgres: {
    label: "PostgreSQL",
    className: "border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-400",
  },
  sqlite: {
    label: "SQLite",
    className: "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-400",
  },
  mysql: {
    label: "MySQL",
    className: "border-orange-500/35 bg-orange-500/15 text-orange-700 dark:text-orange-400",
  },
};

export function EngineBadge({
  engine,
  className = "",
}: {
  engine: DatabaseEngine | string;
  className?: string;
}) {
  const style = ENGINE_BADGE_STYLES[engine as DatabaseEngine] ?? {
    label: engine,
    className: "",
  };
  return (
    <Badge
      variant="outline"
      className={`h-4 px-1.5 text-xs shrink-0 ${style.className} ${className}`}
    >
      {style.label}
    </Badge>
  );
}
