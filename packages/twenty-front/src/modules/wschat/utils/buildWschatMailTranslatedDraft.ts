import { type JSONContent } from '@tiptap/core';
import { TIPTAP_NODE_TYPES, type TipTapNode } from 'twenty-shared/utils';

import { serializeJsonContentAsAdvancedTextEditorDocument } from '@/advanced-text-editor/utils/serializeJsonContentAsAdvancedTextEditorDocument';

const toParagraph = (paragraph: string): JSONContent => ({
  type: TIPTAP_NODE_TYPES.PARAGRAPH,
  content: paragraph
    .split('\n')
    .flatMap((line, index) => [
      ...(index > 0 ? [{ type: TIPTAP_NODE_TYPES.HARD_BREAK }] : []),
      ...(line === '' ? [] : [{ type: TIPTAP_NODE_TYPES.TEXT, text: line }]),
    ]),
});

// The translation as the editor's own document: an empty line starts a paragraph, a single line
// break stays inside one; the blocks that were not text follow, in their order
export const buildWschatMailTranslatedDraft = (
  translation: string,
  keptBlocks: TipTapNode[],
): string =>
  serializeJsonContentAsAdvancedTextEditorDocument({
    type: TIPTAP_NODE_TYPES.DOCUMENT,
    content: [
      ...translation
        .replace(/\r\n?/g, '\n')
        .split(/\n[ \t]*\n\s*/)
        .filter((paragraph) => paragraph.trim() !== '')
        .map(toParagraph),
      ...(keptBlocks as JSONContent[]),
    ],
  });
