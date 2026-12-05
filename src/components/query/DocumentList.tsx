import type { DocumentPage } from "@/bindings";
import { ScrollArea } from "@/components/ui/scroll-area";
import { JsonInspector } from "./JsonInspector";

export function DocumentList({ data }: { data: DocumentPage }) {
  if (data.documents.length === 0) {
    return <p className="p-4 text-xs text-muted-foreground">0 documents matched.</p>;
  }

  return (
    <ScrollArea className="h-full p-3">
      <div className="space-y-2.5">
        {data.documents.map((doc, idx) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: paginated document index
          <JsonInspector key={idx} rawJson={doc} title={`Document #${idx + 1}`} />
        ))}
      </div>
    </ScrollArea>
  );
}
