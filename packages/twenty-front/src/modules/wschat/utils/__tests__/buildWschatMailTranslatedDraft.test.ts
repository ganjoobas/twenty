import { buildWschatMailTranslatedDraft } from '@/wschat/utils/buildWschatMailTranslatedDraft';

const IMAGE = { type: 'image', attrs: { src: 'https://example.com/a.png' } };

describe('buildWschatMailTranslatedDraft', () => {
  it('should make paragraphs of empty lines, line breaks inside them, and put the kept blocks after', () => {
    expect(
      JSON.parse(
        buildWschatMailTranslatedDraft(
          'Hello Ada,\r\n\r\nfirst\nsecond\n\n\n',
          [IMAGE],
        ),
      ),
    ).toEqual({
      type: 'doc',
      attrs: { schemaVersion: expect.any(Number) },
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Hello Ada,' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'first' },
            { type: 'hardBreak' },
            { type: 'text', text: 'second' },
          ],
        },
        IMAGE,
      ],
    });
  });
});
