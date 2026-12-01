import { readWschatMailDraftForTranslation } from '@/wschat/utils/readWschatMailDraftForTranslation';

const document = (content: unknown[]) =>
  JSON.stringify({ type: 'doc', attrs: { schemaVersion: 1 }, content });

const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
const text = (value: string, marks?: unknown[]) => ({
  type: 'text',
  text: value,
  ...(marks ? { marks } : {}),
});
const link = (href: string) => [{ type: 'link', attrs: { href } }];

const IMAGE = { type: 'image', attrs: { src: 'https://example.com/a.png' } };
const HTML = { type: 'html', attrs: { html: '<b>x</b>' } };

describe('readWschatMailDraftForTranslation', () => {
  it('should keep paragraphs apart by an empty line and line breaks as they are', () => {
    expect(
      readWschatMailDraftForTranslation(
        document([
          paragraph(text('Hello '), text('Ada', [{ type: 'bold' }]), text(',')),
          paragraph(),
          paragraph(text('first line'), { type: 'hardBreak' }, text('second')),
        ]),
      ),
    ).toEqual({
      kind: 'text',
      text: 'Hello Ada,\n\nfirst line\nsecond',
      keptBlocks: [],
    });
  });

  it('should keep the address of a link in the text', () => {
    expect(
      readWschatMailDraftForTranslation(
        document([
          paragraph(
            text('See '),
            text('the offer', link('https://example.com/offer')),
            text(' or '),
            text('https://example.com', link('https://example.com')),
            text(', write to '),
            text('ada@example.com', link('mailto:ada@example.com')),
          ),
        ]),
      ),
    ).toMatchObject({
      text: 'See the offer (https://example.com/offer) or https://example.com, write to ada@example.com',
    });
  });

  it('should say the address once for a link split by formatting', () => {
    const href = 'https://example.com/offer';

    expect(
      readWschatMailDraftForTranslation(
        document([
          paragraph(
            text('See the '),
            text('spe', link(href)),
            text('cial', [...link(href), { type: 'bold' }]),
            text(' offer', link(href)),
            text(' now'),
          ),
        ]),
      ),
    ).toMatchObject({
      text: 'See the special offer (https://example.com/offer) now',
    });
  });

  it('should write lists as lines and set aside the blocks that are not text, in order', () => {
    expect(
      readWschatMailDraftForTranslation(
        document([
          { type: 'heading', attrs: { level: 2 }, content: [text('Plan')] },
          IMAGE,
          {
            type: 'bulletList',
            content: [
              { type: 'listItem', content: [paragraph(text('one'))] },
              { type: 'listItem', content: [paragraph(text('two'))] },
            ],
          },
          HTML,
          { type: 'blockquote', content: [paragraph(text('quoted'))] },
        ]),
      ),
    ).toEqual({
      kind: 'text',
      text: 'Plan\n\n- one\n- two\n\nquoted',
      keptBlocks: [IMAGE, HTML],
    });
  });

  it.each([
    ['a variable', { type: 'variableTag', attrs: { variable: '{{name}}' } }],
    ['a mention', { type: 'mentionTag', attrs: { label: 'Ada' } }],
  ])('should refuse a paragraph holding %s', (_, insert) => {
    expect(
      readWschatMailDraftForTranslation(
        document([paragraph(text('Dear '), insert, text(','))]),
      ),
    ).toEqual({ kind: 'hasInserts' });
  });

  it('should take a body that is not a document as text', () => {
    expect(readWschatMailDraftForTranslation('plain words')).toEqual({
      kind: 'text',
      text: 'plain words',
      keptBlocks: [],
    });
  });
});
