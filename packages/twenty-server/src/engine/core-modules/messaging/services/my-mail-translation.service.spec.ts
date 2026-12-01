import { UserInputError } from 'src/engine/core-modules/graphql/utils/graphql-errors.util';
import { MY_MAIL_TRANSLATOR_REFUSED_SUBCODE } from 'src/engine/core-modules/messaging/constants/my-mail-translator.constants';
import { MyMailTranslationService } from 'src/engine/core-modules/messaging/services/my-mail-translation.service';
import {
  type WschatTranslatorSettings,
  WschatTranslatorRefusal,
} from 'src/engine/core-modules/messaging/services/wschat-translator-client.service';

type FakeLink = {
  messageId: string;
  messageChannelId: string;
  text: string | null;
  subject: string | null;
};

const CALLER = {
  workspaceId: 'workspace-1',
  userWorkspaceId: 'me',
  memberEmail: 'me@example.com',
};

const buildService = ({
  links = [],
  ownChannelIds = ['own-channel'],
  translate = async ({ text }: { text: string; to: string }) => ({
    language: 'en',
    translation: `[ru] ${text}`,
  }),
  settings = null,
}: {
  links?: FakeLink[];
  ownChannelIds?: string[];
  translate?: (input: {
    text: string;
    to: string;
  }) => Promise<{ language: string | null; translation: string }>;
  settings?: WschatTranslatorSettings | null;
} = {}) => {
  const cache = new Map<string, unknown>();
  const translateCalls: string[] = [];
  const settingsCalls: string[] = [];

  const repository = {
    createQueryBuilder: () => {
      const parameters: Record<string, unknown> = {};
      const builder = {
        withDeleted: () => builder,
        select: () => builder,
        addSelect: () => builder,
        innerJoin: () => builder,
        limit: () => builder,
        andWhere: (_: string, values?: Record<string, unknown>) => {
          Object.assign(parameters, values ?? {});

          return builder;
        },
        getRawOne: async () => {
          const link = links.find(
            ({ messageId, messageChannelId }) =>
              messageId === parameters.messageId &&
              (parameters.ownChannelIds as string[]).includes(messageChannelId),
          );

          return link ? { text: link.text, subject: link.subject } : undefined;
        },
      };

      return builder;
    },
  };

  const service = new MyMailTranslationService(
    {
      executeInWorkspaceContext: (work: () => unknown) => work(),
      getRepositoryWithoutPermissionChecks: () => repository,
    } as never,
    {
      findOwnMailChannels: async () => ({ messageChannelIds: ownChannelIds }),
    } as never,
    {
      getSettings: async (caller: { memberEmail: string }) => {
        settingsCalls.push(caller.memberEmail);

        return settings;
      },
      translate: async (_: unknown, input: { text: string; to: string }) => {
        translateCalls.push(input.text);

        return translate(input);
      },
    } as never,
    {
      get: async (key: string) => cache.get(key),
      set: async (key: string, value: unknown) => {
        cache.set(key, value);
      },
    } as never,
  );

  return { service, cache, translateCalls, settingsCalls };
};

const OWN_MESSAGE: FakeLink = {
  messageId: 'message-1',
  messageChannelId: 'own-channel',
  text: 'Hello',
  subject: 'Offer',
};

describe('MyMailTranslationService.translateMessage', () => {
  it('should refuse a message that is not in an own mailbox', async () => {
    const { service, translateCalls } = buildService({
      links: [{ ...OWN_MESSAGE, messageChannelId: 'colleague-channel' }],
    });

    expect(
      await service.translateMessage(CALLER, {
        messageId: 'message-1',
        to: 'ru',
        onlyStored: false,
      }),
    ).toBeNull();
    expect(translateCalls).toEqual([]);
  });

  it('should refuse anything when the caller has no mailbox', async () => {
    const { service } = buildService({
      links: [OWN_MESSAGE],
      ownChannelIds: [],
    });

    expect(
      await service.translateMessage(CALLER, {
        messageId: 'message-1',
        to: 'ru',
        onlyStored: false,
      }),
    ).toBeNull();
  });

  it('should translate text and subject from the stored message, then answer from the cache', async () => {
    const { service, cache, translateCalls } = buildService({
      links: [OWN_MESSAGE],
    });
    const expected = {
      language: 'en',
      to: 'ru',
      text: '[ru] Hello',
      subject: '[ru] Offer',
      truncated: false,
      same: false,
    };

    expect(
      await service.translateMessage(CALLER, {
        messageId: 'message-1',
        to: 'ru',
        onlyStored: false,
      }),
    ).toEqual(expected);
    expect([...cache.keys()]).toContain(
      'wschat-mail-translation:workspace-1:message-1:ru',
    );

    translateCalls.length = 0;
    expect(
      await service.translateMessage(CALLER, {
        messageId: 'message-1',
        to: 'ru',
        onlyStored: true,
      }),
    ).toEqual(expected);
    expect(translateCalls).toEqual([]);
  });

  it('should store only the mark for a message already in the language', async () => {
    const { service, cache } = buildService({
      links: [OWN_MESSAGE],
      translate: async () => ({ language: 'ru', translation: '' }),
    });

    await service.translateMessage(CALLER, {
      messageId: 'message-1',
      to: 'ru',
      onlyStored: false,
    });

    expect(
      cache.get('wschat-mail-translation:workspace-1:message-1:ru'),
    ).toEqual({
      language: 'ru',
      to: 'ru',
      text: null,
      subject: null,
      truncated: false,
      same: true,
    });
  });

  it('should answer null for onlyStored without a stored translation, without asking WSChat', async () => {
    const { service, translateCalls } = buildService({ links: [OWN_MESSAGE] });

    expect(
      await service.translateMessage(CALLER, {
        messageId: 'message-1',
        to: 'ru',
        onlyStored: true,
      }),
    ).toBeNull();
    expect(translateCalls).toEqual([]);
  });

  it('should not keep a refused translation and pass WSChat phrase on', async () => {
    const { service, cache } = buildService({
      links: [OWN_MESSAGE],
      translate: async () => {
        throw new WschatTranslatorRefusal(
          402,
          'insufficient_balance',
          'Пополните баланс ИИ.',
        );
      },
    });

    const error = await service
      .translateMessage(CALLER, {
        messageId: 'message-1',
        to: 'ru',
        onlyStored: false,
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UserInputError);
    expect((error as UserInputError).message).toBe('Пополните баланс ИИ.');
    expect((error as UserInputError).extensions.subCode).toBe(
      MY_MAIL_TRANSLATOR_REFUSED_SUBCODE,
    );
    expect(cache.size).toBe(0);
  });
});

describe('MyMailTranslationService.translate', () => {
  it('should answer same without any text when everything is already in the language', async () => {
    const { service } = buildService({
      translate: async () => ({ language: 'ru', translation: '' }),
    });

    expect(
      await service.translate(CALLER, {
        text: 'Привет\u200B',
        subject: 'Тема',
        to: 'ru',
      }),
    ).toEqual({
      language: 'ru',
      to: 'ru',
      text: null,
      subject: null,
      truncated: false,
      same: true,
    });
  });

  it('should answer and keep no text when only the subject was translated', async () => {
    const { service } = buildService({
      translate: async ({ text }) =>
        text === 'Offer'
          ? { language: 'en', translation: 'Предложение' }
          : { language: 'ru', translation: '' },
    });

    expect(
      await service.translate(CALLER, {
        text: 'Привет\u200B',
        subject: 'Offer',
        to: 'ru',
      }),
    ).toMatchObject({
      text: null,
      subject: 'Предложение',
      same: false,
    });
  });

  it('should answer no subject when only the text was translated', async () => {
    const { service } = buildService({
      translate: async ({ text }) =>
        text === 'Тема'
          ? { language: 'ru', translation: '' }
          : { language: 'en', translation: 'Привет' },
    });

    expect(
      await service.translate(CALLER, {
        text: 'Hello',
        subject: 'Тема',
        to: 'ru',
      }),
    ).toMatchObject({ text: 'Привет', subject: null, same: false });
  });

  it('should translate only the cleaned text', async () => {
    const { service, translateCalls } = buildService();

    await service.translate(CALLER, {
      text: '\u200C\u200C Hello\u00AD there \r\n',
      subject: null,
      to: 'ru',
    });

    expect(translateCalls).toEqual(['Hello there']);
  });

  it('should not ask WSChat about a text with nothing left after cleaning', async () => {
    const { service, translateCalls } = buildService();

    expect(
      await service.translate(CALLER, {
        text: '\u200C\u200B \n',
        subject: '\u200B',
        to: 'ru',
      }),
    ).toMatchObject({ same: true, text: null, subject: null });
    expect(translateCalls).toEqual([]);
  });

  it('should translate only the beginning of a text over the ceiling', async () => {
    const { service, translateCalls } = buildService({
      translate: async ({ text }) => ({ language: 'en', translation: text }),
    });
    const paragraph = 'word '.repeat(300).trim();
    const text = Array.from({ length: 25 }, () => paragraph).join('\n\n');

    const translation = await service.translate(CALLER, {
      text,
      subject: null,
      to: 'ru',
    });

    expect(translation.truncated).toBe(true);
    expect(translation.text?.length).toBeLessThanOrEqual(30_000);
    expect(translation.text?.endsWith('word')).toBe(true);
    expect(translateCalls.every((part) => part.length <= 2000)).toBe(true);
  });
});

describe('MyMailTranslationService.translate limits', () => {
  it('should send no half of a surrogate pair cut at the raw limit', async () => {
    const { service, translateCalls } = buildService();
    // The emoji takes characters 119 999 and 120 000; the padding is cleaned away
    const text = `Hi ${'\u200B'.repeat(119_996)}😀tail`;

    await service.translate(CALLER, { text, subject: null, to: 'ru' });

    expect(translateCalls).toEqual(['Hi']);
    expect(
      translateCalls.some((part) =>
        /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(
          part,
        ),
      ),
    ).toBe(false);
  });

  it('should keep no more of a stored subject than of a draft one', async () => {
    const { service, translateCalls } = buildService({
      links: [{ ...OWN_MESSAGE, subject: `${'Тема '.repeat(500)}` }],
    });

    await service.translateMessage(CALLER, {
      messageId: 'message-1',
      to: 'en',
      onlyStored: false,
    });

    expect(translateCalls.every((part) => part.length <= 2000)).toBe(true);
    expect(translateCalls.join('').length).toBeLessThanOrEqual(2000 + 5);
  });

  it('should keep nothing when nothing went to WSChat', async () => {
    const { service, cache, translateCalls } = buildService({
      links: [{ ...OWN_MESSAGE, text: '-- 42 --', subject: '12' }],
    });

    expect(
      await service.translateMessage(CALLER, {
        messageId: 'message-1',
        to: 'ru',
        onlyStored: false,
      }),
    ).toMatchObject({ same: true });
    expect(translateCalls).toEqual([]);
    expect(cache.size).toBe(0);
  });

  it('should cut the raw text before cleaning and say it was cut', async () => {
    const { service, translateCalls } = buildService();

    const translation = await service.translate(CALLER, {
      text: `Hello there.${'\u200B'.repeat(130_000)}tail words`,
      subject: null,
      to: 'ru',
    });

    expect(translateCalls).toEqual(['Hello there.']);
    expect(translation.truncated).toBe(true);
  });

  it('should refuse with its own phrase after the deadline', async () => {
    jest.useFakeTimers();
    const { service } = buildService({
      translate: () => new Promise(() => undefined),
    });

    const outcome = service
      .translate(CALLER, { text: 'Hello there', subject: null, to: 'ru' })
      .catch((error: unknown) => error);

    for (let turn = 0; turn < 10; turn += 1) {
      await Promise.resolve();
    }
    jest.advanceTimersByTime(50_000);

    const error = await outcome;

    expect(error).toBeInstanceOf(UserInputError);
    expect((error as UserInputError).message).toBe(
      'Перевод занял слишком много времени — попробуйте ещё раз.',
    );
    expect((error as UserInputError).extensions.subCode).toBe(
      MY_MAIL_TRANSLATOR_REFUSED_SUBCODE,
    );
  });
});

describe('MyMailTranslationService.getTranslator', () => {
  it('should leave the viewer language out of the suggestions and ask WSChat once a minute', async () => {
    const { service, settingsCalls } = buildService({
      settings: {
        enabled: true,
        reason: null,
        viewerLanguage: 'ru',
        clientLanguages: ['en', 'ru', 'ky'],
        catalog: [{ code: 'ru', name: 'Русский' }],
      },
    });

    const translator = await service.getTranslator(CALLER);

    expect(translator).toEqual({
      enabled: true,
      reason: null,
      viewerLanguage: 'ru',
      suggestedLanguages: ['en', 'ky'],
      languages: [{ code: 'ru', name: 'Русский' }],
    });
    expect(await service.getTranslator(CALLER)).toEqual(translator);
    expect(settingsCalls).toEqual(['me@example.com']);
  });

  it('should be off when WSChat cannot be asked', async () => {
    const { service } = buildService({ settings: null });

    expect(await service.getTranslator(CALLER)).toMatchObject({
      enabled: false,
      languages: [],
    });
  });
});
