import { json, jsonParseLinter } from "@codemirror/lang-json";
import { linter, lintGutter } from "@codemirror/lint";
import { EditorView } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { useMemo } from "react";

/**
 * Smooth CodeMirror 6 JSON editor (the engine behind Compass's
 * `@mongodb-js/compass-editor`): virtualized viewport, syntax highlighting,
 * folding, and live JSON lint diagnostics. Lazy-loaded by callers.
 */
interface LazyDocumentEditorProps {
  value: string;
  onChange: (value: string) => void;
  dark: boolean;
  ariaLabel?: string;
  className?: string;
}

const documentTheme = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--foreground)",
    fontSize: "12px",
  },
  ".cm-gutters": {
    backgroundColor: "transparent",
    color: "var(--muted-foreground)",
    borderRight: "1px solid var(--border)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "var(--accent)",
  },
  ".cm-activeLine": {
    backgroundColor: "rgba(255, 255, 255, 0.04)",
  },
});

export default function LazyDocumentEditor({
  value,
  onChange,
  dark,
  ariaLabel,
  className,
}: LazyDocumentEditorProps) {
  const extensions = useMemo(
    () => [documentTheme, json(), linter(jsonParseLinter()), lintGutter()],
    [],
  );

  return (
    <div
      className={`h-full w-full overflow-hidden [&_.cm-editor]:h-full [&_.cm-scroller]:overflow-auto ${className ?? ""}`}
    >
      <CodeMirror
        value={value}
        height="100%"
        className="h-full"
        theme={dark ? "dark" : "light"}
        extensions={extensions}
        onChange={onChange}
        aria-label={ariaLabel}
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          highlightActiveLine: true,
          autocompletion: false,
        }}
      />
    </div>
  );
}
