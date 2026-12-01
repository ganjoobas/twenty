import { isString } from '@sniptt/guards';
import {
  parseTipTapJsonDocument,
  TIPTAP_MARK_TYPES,
  TIPTAP_NODE_TYPES,
  type TipTapNode,
} from 'twenty-shared/utils';

export type WschatMailDraftForTranslation =
  // The text goes to the translator; the other top-level blocks come back after it unchanged
  | { kind: 'text'; text: string; keptBlocks: TipTapNode[] }
  // An insert with no text of its own (a variable, a mention) would be lost: nothing is translated
  | { kind: 'hasInserts' };

const TEXT_BLOCK_TYPES = new Set<string>([
  TIPTAP_NODE_TYPES.PARAGRAPH,
  TIPTAP_NODE_TYPES.HEADING,
  TIPTAP_NODE_TYPES.CODE_BLOCK,
  TIPTAP_NODE_TYPES.BLOCKQUOTE,
  TIPTAP_NODE_TYPES.BULLET_LIST,
  TIPTAP_NODE_TYPES.ORDERED_LIST,
  TIPTAP_NODE_TYPES.TASK_LIST,
  TIPTAP_NODE_TYPES.LIST_ITEM,
  TIPTAP_NODE_TYPES.TASK_ITEM,
]);

const LIST_TYPES = new Set<string>([
  TIPTAP_NODE_TYPES.BULLET_LIST,
  TIPTAP_NODE_TYPES.ORDERED_LIST,
  TIPTAP_NODE_TYPES.TASK_LIST,
]);

class InsertFound extends Error {}

const getLinkHref = (node: TipTapNode): string | null => {
  const href = node.marks?.find((mark) => mark.type === TIPTAP_MARK_TYPES.LINK)
    ?.attrs?.href;

  return isString(href) && href !== '' ? href : null;
};

// A link keeps its address in the text, so the translation cannot drop it
const renderLink = (text: string, href: string | null): string =>
  href === null || href === text || href === `mailto:${text}`
    ? text
    : `${text} (${href})`;

// Neighbouring pieces of one link (part of it bold, say) are one link, its address said once
const renderInlines = (nodes: TipTapNode[]): string => {
  const runs: { text: string; href: string | null }[] = [];

  for (const node of nodes) {
    if (node.type === TIPTAP_NODE_TYPES.HARD_BREAK) {
      runs.push({ text: '\n', href: null });
      continue;
    }

    if (node.type !== TIPTAP_NODE_TYPES.TEXT) {
      throw new InsertFound();
    }

    const href = getLinkHref(node);
    const lastRun = runs[runs.length - 1];

    if (href !== null && lastRun?.href === href) {
      lastRun.text += node.text ?? '';
    } else {
      runs.push({ text: node.text ?? '', href });
    }
  }

  return runs.map(({ text, href }) => renderLink(text, href)).join('');
};

const renderTextBlock = (node: TipTapNode): string => {
  if (LIST_TYPES.has(node.type)) {
    return (node.content ?? [])
      .map(
        (item, index) =>
          `${node.type === TIPTAP_NODE_TYPES.ORDERED_LIST ? `${index + 1}.` : '-'} ${renderBlocks(item.content ?? [])}`,
      )
      .join('\n');
  }

  if (
    node.type === TIPTAP_NODE_TYPES.BLOCKQUOTE ||
    node.type === TIPTAP_NODE_TYPES.LIST_ITEM ||
    node.type === TIPTAP_NODE_TYPES.TASK_ITEM
  ) {
    return renderBlocks(node.content ?? []);
  }

  return renderInlines(node.content ?? []);
};

const renderBlocks = (nodes: TipTapNode[]): string =>
  nodes
    .map((node) => {
      if (!TEXT_BLOCK_TYPES.has(node.type)) {
        throw new InsertFound();
      }

      return renderTextBlock(node);
    })
    .filter((block) => block.trim() !== '')
    .join('\n\n');

// The composer's body (a TipTap document) as plain text: blocks apart by an empty line, line
// breaks kept; a body that is not a document is already text
export const readWschatMailDraftForTranslation = (
  serializedDocument: string,
): WschatMailDraftForTranslation => {
  const document = parseTipTapJsonDocument(serializedDocument);

  if (document === undefined) {
    return { kind: 'text', text: serializedDocument, keptBlocks: [] };
  }

  const blocks = document.content ?? [];

  try {
    return {
      kind: 'text',
      text: renderBlocks(
        blocks.filter((block) => TEXT_BLOCK_TYPES.has(block.type)),
      ),
      keptBlocks: blocks.filter((block) => !TEXT_BLOCK_TYPES.has(block.type)),
    };
  } catch (error) {
    if (error instanceof InsertFound) {
      return { kind: 'hasInserts' };
    }

    throw error;
  }
};
