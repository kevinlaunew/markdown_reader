import { useCallback } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { markdown } from '@codemirror/lang-markdown'
import { EditorView } from '@codemirror/view'
import { useStore } from '@/store/useStore'

const customTheme = EditorView.theme({
  '&': {
    fontSize: '14px',
    backgroundColor: '#1e1e2e',
  },
  '.cm-content': {
    fontFamily: '"JetBrains Mono", "Fira Code", monospace',
    caretColor: '#a6e3a1',
    lineHeight: '1.7',
    padding: '16px 0',
  },
  '.cm-gutters': {
    backgroundColor: '#181825',
    color: '#6c7086',
    border: 'none',
    paddingRight: '8px',
  },
  '.cm-activeLineGutter': {
    backgroundColor: '#1e1e2e',
    color: '#cdd6f4',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(166, 227, 161, 0.05)',
  },
  '.cm-selectionBackground': {
    backgroundColor: 'rgba(166, 227, 161, 0.15) !important',
  },
  '.cm-cursor': {
    borderLeftColor: '#a6e3a1',
    borderLeftWidth: '2px',
  },
  '&.cm-focused .cm-selectionBackground': {
    backgroundColor: 'rgba(166, 227, 161, 0.2) !important',
  },
  '.cm-line': {
    padding: '0 16px',
  },
  '.cm-foldGutter': {
    width: '16px',
  },
})

export default function Editor() {
  const { content, setContent } = useStore()

  const handleChange = useCallback((value: string) => {
    setContent(value)
  }, [setContent])

  return (
    <div className="h-full overflow-hidden">
      <CodeMirror
        value={content}
        onChange={handleChange}
        extensions={[
          markdown(),
          EditorView.lineWrapping,
        ]}
        theme={customTheme}
        className="h-full cm-editor"
        basicSetup={{
          lineNumbers: true,
          highlightActiveLineGutter: true,
          highlightActiveLine: true,
          foldGutter: true,
          bracketMatching: true,
          autocompletion: true,
          indentOnInput: true,
        }}
      />
    </div>
  )
}
