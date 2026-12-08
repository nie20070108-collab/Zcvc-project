import React, { useEffect } from 'react';
import { EditorContent, useEditor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';

export const blankDocument: JSONContent = { type: 'doc', content: [{ type: 'paragraph' }] };
export function RichEditor({ value, onChange }: { value: JSONContent; onChange: (value: JSONContent) => void }) {
  const editor = useEditor({ extensions: [StarterKit.configure({ heading: { levels: [2, 3] }, blockquote: false, codeBlock: false, horizontalRule: false, code: false, link: false, underline: false })], content: value, onUpdate: ({ editor: current }) => onChange(current.getJSON()) });
  useEffect(() => { if (editor && JSON.stringify(editor.getJSON()) !== JSON.stringify(value)) editor.commands.setContent(value, { emitUpdate: false }); }, [editor, value]);
  if (!editor) return <div>编辑器加载中…</div>;
  return <div className="rich-editor"><div className="editor-toolbar" role="toolbar" aria-label="正文格式">
    <button type="button" onClick={() => editor.chain().focus().setParagraph().run()}>正文</button>
    <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>标题</button>
    <button type="button" onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>小标题</button>
    <button type="button" onClick={() => editor.chain().focus().toggleBold().run()}><strong>加粗</strong></button>
    <button type="button" onClick={() => editor.chain().focus().toggleItalic().run()}><em>斜体</em></button>
    <button type="button" onClick={() => editor.chain().focus().toggleBulletList().run()}>无序列表</button>
    <button type="button" onClick={() => editor.chain().focus().toggleOrderedList().run()}>有序列表</button>
  </div><EditorContent editor={editor} /></div>;
}
