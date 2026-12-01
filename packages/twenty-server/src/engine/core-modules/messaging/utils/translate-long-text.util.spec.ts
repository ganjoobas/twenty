import { WschatTranslatorRefusal } from 'src/engine/core-modules/messaging/services/wschat-translator-client.service';
import {
  type TranslatePart,
  TranslationDeadlineExceeded,
  translateTexts,
} from 'src/engine/core-modules/messaging/utils/translate-long-text.util';

const translate = (
  texts: string[],
  translatePart: TranslatePart,
  maxPartLength = 10,
) =>
  translateTexts({
    texts,
    translatePart,
    maxPartLength,
    concurrency: 3,
    deadlineMs: 50_000,
  });

const upperCase = async (text: string) => ({
  language: 'en',
  translation: text.toUpperCase(),
});

// The suite runs on fake timers: waiting is done in microtask turns
const waitTurns = async (turns: number) => {
  for (let turn = 0; turn < turns; turn += 1) {
    await Promise.resolve();
  }
};

const failed = (code: string | null = 'translation_failed') =>
  new WschatTranslatorRefusal(422, code, 'Не удалось перевести этот кусок.');

// Two sentences of 120 characters: long enough to be halved after a failure
const FIRST = `${'a'.repeat(118)}.`;
const SECOND = `${'b'.repeat(118)}.`;
const LONG_PART = `${FIRST} ${SECOND}`;

describe('translateTexts', () => {
  it('should keep the order of the parts and their separators', async () => {
    // Earlier parts answer last
    const translatePart: TranslatePart = async (text) => {
      await waitTurns(text.startsWith('one') ? 20 : 1);

      return upperCase(text);
    };

    expect(
      await translate(['one aaaaa\n\ntwo bbbbb\n\nthree'], translatePart),
    ).toEqual([
      {
        language: 'en',
        text: 'ONE AAAAA\n\nTWO BBBBB\n\nTHREE',
        same: false,
        isSent: true,
      },
    ]);
  });

  it('should send at most three parts at once, subject and text together', async () => {
    let running = 0;
    let mostRunning = 0;
    const translatePart: TranslatePart = async (text) => {
      running += 1;
      mostRunning = Math.max(mostRunning, running);
      await waitTurns(5);
      running -= 1;

      return upperCase(text);
    };

    const [text, subject] = await translate(
      [
        Array.from({ length: 6 }, (_, index) => `part ${index}`).join('\n\n'),
        'sub one\n\nsub two\n\nsub three',
      ],
      translatePart,
    );

    expect(mostRunning).toBe(3);
    expect(text.text.startsWith('PART 0')).toBe(true);
    expect(subject.text).toBe('SUB ONE\n\nSUB TWO\n\nSUB THREE');
  });

  it('should send nothing more once a part is refused', async () => {
    const translatePart = jest.fn<
      ReturnType<TranslatePart>,
      [string, AbortSignal]
    >(async (text) => {
      if (text === 'part 0') {
        throw new WschatTranslatorRefusal(402, 'daily_limit', 'Лимит.');
      }
      await waitTurns(3);

      return upperCase(text);
    });

    await expect(
      translate(
        [
          Array.from({ length: 15 }, (_, index) => `part ${index}`).join(
            '\n\n',
          ),
        ],
        translatePart,
      ),
    ).rejects.toBeInstanceOf(WschatTranslatorRefusal);
    await waitTurns(50);

    expect(translatePart.mock.calls.length).toBeLessThanOrEqual(3);
  });

  it('should abort the requests already sent once a part is refused', async () => {
    const signals: AbortSignal[] = [];
    const refusal = new WschatTranslatorRefusal(402, 'daily_limit', 'Лимит.');
    const translatePart: TranslatePart = async (text, signal) => {
      signals.push(signal);

      if (text === 'part 2') {
        throw refusal;
      }

      return new Promise((_, reject) =>
        signal.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        ),
      );
    };

    await expect(
      translate(
        [Array.from({ length: 6 }, (_, index) => `part ${index}`).join('\n\n')],
        translatePart,
      ),
    ).rejects.toBe(refusal);
    expect(signals).toHaveLength(3);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
  });

  it('should say whether anything went to WSChat', async () => {
    const [withWords, withoutWords] = await translate(
      ['hello', '-- 42 --'],
      upperCase,
    );

    expect(withWords.isSent).toBe(true);
    expect(withoutWords.isSent).toBe(false);
  });

  it('should keep a part already in the target language and not send one without letters', async () => {
    const translatePart = jest.fn<
      ReturnType<TranslatePart>,
      [string, AbortSignal]
    >(async (text) =>
      text.startsWith('уже')
        ? { language: 'ru', translation: '' }
        : upperCase(text),
    );

    expect(
      await translate(['уже ок\n\n-- 42 --\n\nhello'], translatePart),
    ).toEqual([
      {
        language: 'ru',
        text: 'уже ок\n\n-- 42 --\n\nHELLO',
        same: false,
        isSent: true,
      },
    ]);
    expect(translatePart.mock.calls.map(([text]) => text)).toEqual([
      'уже ок',
      'hello',
    ]);
  });

  it('should say same when every part came back empty', async () => {
    expect(
      await translate(['уже ок\n\nтоже'], async () => ({
        language: 'ru',
        translation: '',
      })),
    ).toEqual([
      { language: 'ru', text: 'уже ок\n\nтоже', same: true, isSent: true },
    ]);
  });

  it('should retry a failed long part once as halves, skipping halves without letters', async () => {
    const translatePart = jest.fn<
      ReturnType<TranslatePart>,
      [string, AbortSignal]
    >(async (text) => {
      if (text.length > 200) {
        throw failed();
      }

      return upperCase(text);
    });

    const [result] = await translate(
      [`${LONG_PART}\n\n12345`],
      translatePart,
      1000,
    );

    expect(result.text).toBe(
      `${FIRST.toUpperCase()} ${SECOND.toUpperCase()}\n\n12345`,
    );
    expect(translatePart.mock.calls.map(([text]) => text)).toEqual([
      `${LONG_PART}\n\n12345`,
      FIRST,
      SECOND,
    ]);
  });

  it('should refuse a short part at once instead of halving it', async () => {
    const translatePart = jest.fn<
      ReturnType<TranslatePart>,
      [string, AbortSignal]
    >(async () => {
      throw failed();
    });

    await expect(translate(['𠮷'], translatePart, 1)).rejects.toBeInstanceOf(
      WschatTranslatorRefusal,
    );
    expect(translatePart).toHaveBeenCalledTimes(1);
  });

  it('should refuse the whole text when a half fails again', async () => {
    await expect(
      translate(
        [LONG_PART],
        async (text) => {
          if (text !== FIRST) {
            throw failed();
          }

          return upperCase(text);
        },
        1000,
      ),
    ).rejects.toBeInstanceOf(WschatTranslatorRefusal);
  });

  it.each([
    ['a validation 422 without a code', failed(null)],
    [
      'an empty balance',
      new WschatTranslatorRefusal(402, 'insufficient_balance', 'Пополните.'),
    ],
  ])('should not retry %s', async (_, refusal) => {
    const translatePart = jest.fn<
      ReturnType<TranslatePart>,
      [string, AbortSignal]
    >(async () => {
      throw refusal;
    });

    await expect(translate([LONG_PART], translatePart, 1000)).rejects.toBe(
      refusal,
    );
    expect(translatePart).toHaveBeenCalledTimes(1);
  });

  it('should give up at the deadline and send nothing after it', async () => {
    jest.useFakeTimers();
    const translatePart = jest.fn<
      ReturnType<TranslatePart>,
      [string, AbortSignal]
    >(() => new Promise(() => undefined));

    const translation = translate(
      [Array.from({ length: 9 }, (_, index) => `part ${index}`).join('\n\n')],
      translatePart,
    );
    const outcome = translation.catch((error: unknown) => error);

    await waitTurns(5);
    jest.advanceTimersByTime(50_000);

    expect(await outcome).toBeInstanceOf(TranslationDeadlineExceeded);
    expect(translatePart).toHaveBeenCalledTimes(3);
    expect(translatePart.mock.calls.every(([, signal]) => signal.aborted)).toBe(
      true,
    );
  });
});
