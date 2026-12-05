import type { DocumentPage } from "@/bindings";
import { ScrollArea } from "@/components/ui/scroll-area";
import { JsonInspector } from "./JsonInspector";

interface DocumentListProps {
  data: DocumentPage;
  readOnly?: boolean;
  onMongoDocumentAction?: (operation: string, queryText: string) => void;
}

export function DocumentList({ data, readOnly = false, onMongoDocumentAction }: DocumentListProps) {
  if (data.documents.length === 0) {
    return <p className="p-4 text-xs text-muted-foreground">0 documents matched.</p>;
  }

  return (
    <ScrollArea className="h-full p-3">
      <div className="space-y-2.5">
        {data.documents.map((doc, idx) => (
          <JsonInspector
            key={doc}
            rawJson={doc}
            title={`Document #${idx + 1}`}
            readOnly={readOnly}
            onEdit={
              onMongoDocumentAction
                ? (document) => {
                    if (!("_id" in document)) return;
                    onMongoDocumentAction(
                      "replaceOne",
                      JSON.stringify({ filter: { _id: document._id }, replacement: document }),
                    );
                  }
                : undefined
            }
            onDuplicate={
              onMongoDocumentAction
                ? (document) => {
                    const { _id: _ignored, ...copy } = document;
                    onMongoDocumentAction("insertOne", JSON.stringify(copy));
                  }
                : undefined
            }
            onDelete={
              onMongoDocumentAction
                ? (documentId) =>
                    onMongoDocumentAction("deleteOne", JSON.stringify({ _id: documentId }))
                : undefined
            }
          />
        ))}
      </div>
    </ScrollArea>
  );
}
