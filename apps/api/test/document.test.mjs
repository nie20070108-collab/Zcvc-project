import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDocument, documentText, plainTextDocument } from '../dist/modules/content/document.js';

test('safe formatted document is normalized with no injected attributes', () => {
  const doc = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2, onclick: 'evil' }, content: [{ type: 'text', text: '<script>x</script>', marks: [{ type: 'bold', attrs: { onclick: 'evil' } }] }] }] };
  const result = normalizeDocument(doc);
  assert.deepEqual(result, { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '<script>x</script>', marks: [{ type: 'bold' }] }] }] });
  assert.equal(documentText(result), '<script>x</script>');
});
test('unsupported nodes, unsafe marks and excessive text are rejected', () => {
  assert.equal(normalizeDocument({ type: 'doc', content: [{ type: 'script', content: [] }] }), null);
  assert.equal(normalizeDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] }] }] }), null);
  assert.equal(normalizeDocument({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x'.repeat(20001) }] }] }), null);
  assert.equal(normalizeDocument({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [] }] }), null);
});
test('legacy text retains paragraph boundaries', () => {
  assert.equal(documentText(plainTextDocument('one\ntwo')), 'one\ntwo');
});
