import type { Prisma } from '../../generated/prisma/client.js';

type SafeNode = { type: string; text?: string; attrs?: { level: number }; marks?: Array<{ type: string }>; content?: SafeNode[] };
type Context = 'root' | 'block' | 'inline' | 'list';
export function normalizeDocument(value: unknown): Prisma.InputJsonValue | null {
  let nodes = 0; let textLength = 0;
  function visit(raw: unknown, context: Context, depth: number): SafeNode | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || depth > 8 || ++nodes > 2000) return null;
    const x = raw as Record<string, unknown>; const type = x.type;
    if (typeof type !== 'string') return null;
    const allowed = context === 'root' ? ['doc'] : context === 'block' ? ['paragraph', 'heading', 'bulletList', 'orderedList'] : context === 'list' ? ['listItem'] : ['text', 'hardBreak'];
    if (!allowed.includes(type)) return null;
    if (type === 'text') {
      if (typeof x.text !== 'string' || !x.text.length) return null;
      textLength += [...x.text].length; if (textLength > 20000) return null;
      const node: SafeNode = { type, text: x.text };
      if (x.marks !== undefined) {
        if (!Array.isArray(x.marks) || x.marks.length > 3) return null;
        const seen = new Set<string>(); const marks: Array<{ type: string }> = [];
        for (const mark of x.marks) {
          if (!mark || typeof mark !== 'object' || Array.isArray(mark) || !('type' in mark) || typeof mark.type !== 'string' || !['bold', 'italic', 'strike'].includes(mark.type) || seen.has(mark.type)) return null;
          seen.add(mark.type); marks.push({ type: mark.type });
        }
        if (marks.length) node.marks = marks;
      }
      return node;
    }
    if (type === 'hardBreak') return { type };
    const node: SafeNode = { type };
    if (type === 'heading') {
      if (!x.attrs || typeof x.attrs !== 'object' || !('level' in x.attrs) || ![2, 3].includes(Number(x.attrs.level))) return null;
      node.attrs = { level: Number(x.attrs.level) };
    }
    const childContext: Context = type === 'doc' || type === 'listItem' ? 'block' : type === 'bulletList' || type === 'orderedList' ? 'list' : 'inline';
    if (x.content !== undefined) {
      if (!Array.isArray(x.content)) return null;
      const children: SafeNode[] = [];
      for (const child of x.content) { const value = visit(child, childContext, depth + 1); if (!value) return null; children.push(value); }
      node.content = children;
    } else node.content = [];
    if ((type === 'doc' || type === 'bulletList' || type === 'orderedList' || type === 'listItem') && !node.content.length) return null;
    return node;
  }
  const result = visit(value, 'root', 0);
  return result as Prisma.InputJsonValue | null;
}
export function plainTextDocument(value: string): Prisma.InputJsonValue {
  return { type: 'doc', content: value.split(/\r?\n/).map(line => ({ type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [] })) };
}
export function documentText(value: unknown): string {
  const doc = normalizeDocument(value); if (!doc) return '';
  function read(node: unknown): string {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return '';
    const x = node as Record<string, unknown>;
    if (x.type === 'text') return typeof x.text === 'string' ? x.text : '';
    if (x.type === 'hardBreak') return '\n';
    const children = Array.isArray(x.content) ? x.content.map(read) : [];
    return ['doc', 'bulletList', 'orderedList', 'listItem'].includes(String(x.type)) ? children.join('\n') : children.join('');
  }
  return read(doc);
}
