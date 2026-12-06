import { NodeViewContent, NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react';
import { Check, Copy } from '@phosphor-icons/react';
import { useCopyFeedback } from '../../../hooks/useCopyFeedback';

/** Languages offered in the picker. Any other language already in the file stays selectable. */
export const CODE_LANGUAGES = [
  'bash', 'c', 'cpp', 'csharp', 'css', 'diff', 'go', 'graphql', 'html', 'java', 'javascript', 'json',
  'kotlin', 'markdown', 'php', 'python', 'ruby', 'rust', 'shell', 'sql', 'swift', 'typescript', 'xml', 'yaml',
];

/** Code block with a header: language picker and copy button, above the highlighted code. */
export function CodeBlockView({ node, updateAttributes, editor }: ReactNodeViewProps) {
  const [copied, copy] = useCopyFeedback();
  const language = (node.attrs.language as string | null) ?? '';
  const languages = language && !CODE_LANGUAGES.includes(language) ? [language, ...CODE_LANGUAGES] : CODE_LANGUAGES;

  return (
    <NodeViewWrapper className="code-block">
      <div className="code-block-header" contentEditable={false}>
        <select
          aria-label="Code language"
          value={language}
          disabled={!editor.isEditable}
          onChange={(e) => updateAttributes({ language: e.target.value || null })}
        >
          <option value="">Auto</option>
          {languages.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <button type="button" aria-label="Copy code" onClick={() => void copy('code', node.textContent)}>
          {copied === 'code' ? <Check size={13} weight="bold" /> : <Copy size={13} />}
          <span>{copied === 'code' ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre>
        <NodeViewContent<'code'> as="code" className={language ? `language-${language}` : undefined} />
      </pre>
    </NodeViewWrapper>
  );
}
