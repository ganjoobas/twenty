import { MyMailTranslationService } from 'src/engine/core-modules/messaging/services/my-mail-translation.service';
import { cleanTextForTranslation } from 'src/engine/core-modules/messaging/utils/clean-text-for-translation.util';

jest.mock(
  'src/engine/core-modules/messaging/utils/clean-text-for-translation.util',
  () => {
    const actual = jest.requireActual(
      'src/engine/core-modules/messaging/utils/clean-text-for-translation.util',
    );

    return {
      cleanTextForTranslation: jest.fn(actual.cleanTextForTranslation),
    };
  },
);

describe('MyMailTranslationService raw cut', () => {
  it('should cut a huge mail before cleaning it', async () => {
    const service = new MyMailTranslationService(
      {} as never,
      {} as never,
      {
        translate: async (_: unknown, { text }: { text: string }) => ({
          language: 'en',
          translation: text,
        }),
      } as never,
      {} as never,
    );
    const hugeText = 'word '.repeat(5 * 1024 * 1024);

    const translation = await service.translate(
      { workspaceId: 'workspace-1', memberEmail: 'me@example.com' },
      { text: hugeText, subject: null, to: 'ru' },
    );

    const cleanedLengths = jest
      .mocked(cleanTextForTranslation)
      .mock.calls.map(([text]) => text.length);

    expect(Math.max(...cleanedLengths)).toBeLessThanOrEqual(120_000);
    expect(translation.truncated).toBe(true);
  });
});
