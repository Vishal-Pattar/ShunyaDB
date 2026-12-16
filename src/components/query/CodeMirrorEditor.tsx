import { json } from "@codemirror/lang-json";
import { MySQL, PostgreSQL, SQLite, sql } from "@codemirror/lang-sql";
import { EditorView, keymap } from "@codemirror/view";
import CodeMirror from "@uiw/react-codemirror";
import { useMemo } from "react";
import type { DatabaseEngine } from "@/bindings";

interface CodeMirrorEditorProps {
  value: string;
  engine: DatabaseEngine;
  dark: boolean;
  onChange: (val: string) => void;
  onSaveShortcut: () => void;
  onExecuteShortcut: () => void;
}

const shunyaSurfaceTheme = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--foreground)",
    fontSize: "13px",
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

export default function CodeMirrorEditor({
  value,
  engine,
  dark,
  onChange,
  onSaveShortcut,
  onExecuteShortcut,
}: CodeMirrorEditorProps) {
  const extensions = useMemo(() => {
    const langExt =
      engine === "mongoDb"
        ? json()
        : sql({
            dialect: engine === "postgres" ? PostgreSQL : engine === "mysql" ? MySQL : SQLite,
          });

    const runKeymap = keymap.of([
      {
        key: "Mod-s",
        run: () => {
          onSaveShortcut();
          return true;
        },
      },
      {
        key: "Mod-Enter",
        run: () => {
          onExecuteShortcut();
          return true;
        },
      },
    ]);

    return [shunyaSurfaceTheme, langExt, runKeymap];
  }, [engine, onExecuteShortcut, onSaveShortcut]);

  return (
    <div className="h-full w-full overflow-hidden bg-card/40 [&_.cm-editor]:h-full [&_.cm-scroller]:overflow-auto">
      <CodeMirror
        value={value}
        height="100%"
        className="h-full"
        theme={dark ? "dark" : "light"}
        extensions={extensions}
        onChange={onChange}
        basicSetup={{
          lineNumbers: true,
          foldGutter: true,
          autocompletion: true,
          highlightActiveLine: true,
        }}
      />
    </div>
  );
}
