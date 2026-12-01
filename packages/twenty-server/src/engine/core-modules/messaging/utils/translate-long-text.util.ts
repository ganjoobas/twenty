import { isDefined } from 'twenty-shared/utils';

import {
  type WschatTranslatedPart,
  WschatTranslatorRefusal,
} from 'src/engine/core-modules/messaging/services/wschat-translator-client.service';
import {
  joinTranslationParts,
  splitTextForTranslation,
  type TranslationPart,
} from 'src/engine/core-modules/messaging/utils/split-text-for-translation.util';

// `signal` aborts once the operation is stopped, so no paid request lives on uselessly
export type TranslatePart = (
  text: string,
  signal: AbortSignal,
) => Promise<WschatTranslatedPart>;

export type LongTextTranslation = {
  // null when nothing was sent (no words) or WSChat did not name it
  language: string | null;
  text: string;
  // Every part sent came back empty: already in the target language
  same: boolean;
  // Some part of it went to WSChat
  isSent: boolean;
};

// The whole operation ran past its deadline; nothing more is sent
export class TranslationDeadlineExceeded extends Error {
  constructor() {
    super('Translation ran past its deadline');
  }
}

// Halving a part shorter than this cannot make it easier for WSChat
const RETRY_PART_MIN_LENGTH = 200;

// A part with no letter (blank, digits, a signature line of dashes) is kept without asking WSChat
const hasLetters = (text: string) => /\p{L}/u.test(text);

type PartAnswer = WschatTranslatedPart & { same: boolean };

type Operation = {
  translatePart: TranslatePart;
  // Set by the first refusal or the deadline: no part is sent after it
  isStopped: boolean;
  controller: AbortController;
};

const stop = (operation: Operation) => {
  operation.isStopped = true;
  operation.controller.abort();
};

const send = async (operation: Operation, text: string) => {
  if (operation.isStopped) {
    throw new TranslationDeadlineExceeded();
  }

  return operation.translatePart(text, operation.controller.signal);
};

const translateHalves = async (
  operation: Operation,
  parts: TranslationPart[],
): Promise<PartAnswer> => {
  const translations: string[] = [];
  let language: string | null = null;
  let same = true;

  for (const part of parts) {
    if (!hasLetters(part.text)) {
      translations.push(part.text);
      continue;
    }

    const answer = await send(operation, part.text);

    language ??= answer.language;
    same &&= answer.translation === '';
    translations.push(
      answer.translation === '' ? part.text : answer.translation,
    );
  }

  return {
    language,
    translation: joinTranslationParts(parts, translations),
    same,
  };
};

// A failed translation of a part (422 translation_failed) is retried once as halves; any other
// refusal, a field validation 422 (no code) included, or a second failure refuses the whole text
const translateWithOneSplit = async (
  operation: Operation,
  part: TranslationPart,
): Promise<PartAnswer> => {
  try {
    const answer = await send(operation, part.text);

    return { ...answer, same: answer.translation === '' };
  } catch (error) {
    if (
      !(error instanceof WschatTranslatorRefusal) ||
      error.status !== 422 ||
      error.code !== 'translation_failed' ||
      part.text.length < RETRY_PART_MIN_LENGTH
    ) {
      throw error;
    }

    return translateHalves(
      operation,
      splitTextForTranslation(part.text, Math.ceil(part.text.length / 2)),
    );
  }
};

const runWithConcurrency = async <TItem, TResult>(
  operation: Operation,
  items: TItem[],
  concurrency: number,
  work: (item: TItem) => Promise<TResult>,
): Promise<TResult[]> => {
  const results: TResult[] = new Array(items.length);
  let next = 0;

  const worker = async () => {
    while (next < items.length && !operation.isStopped) {
      const index = next++;

      try {
        results[index] = await work(items[index]);
      } catch (error) {
        // Promise.all keeps this first error; the aborts it causes are only rejections after it
        stop(operation);
        throw error;
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, worker),
  );

  return results;
};

// Several texts (a subject and a body) share one pool, so one operation never has more than
// `concurrency` requests in flight; the deadline stops sending and refuses the whole operation
export const translateTexts = async ({
  texts,
  translatePart,
  maxPartLength,
  concurrency,
  deadlineMs,
}: {
  texts: string[];
  translatePart: TranslatePart;
  maxPartLength: number;
  concurrency: number;
  deadlineMs: number;
}): Promise<LongTextTranslation[]> => {
  const operation: Operation = {
    translatePart,
    isStopped: false,
    controller: new AbortController(),
  };
  const partsByText = texts.map((text) =>
    splitTextForTranslation(text, maxPartLength),
  );
  const jobs = partsByText.flat();

  let deadline: ReturnType<typeof setTimeout> | undefined;

  const answers = await Promise.race([
    runWithConcurrency(operation, jobs, concurrency, (part) =>
      hasLetters(part.text)
        ? translateWithOneSplit(operation, part)
        : Promise.resolve(null),
    ),
    new Promise<never>((_, reject) => {
      deadline = setTimeout(() => {
        reject(new TranslationDeadlineExceeded());
        stop(operation);
      }, deadlineMs);
    }),
  ]).finally(() => clearTimeout(deadline));

  let firstJob = 0;

  return partsByText.map((parts) => {
    const textAnswers = answers.slice(firstJob, firstJob + parts.length);

    firstJob += parts.length;
    const sentAnswers = textAnswers.filter(isDefined);

    return {
      language:
        sentAnswers.find(({ language }) => isDefined(language))?.language ??
        null,
      text: joinTranslationParts(
        parts,
        textAnswers.map((answer, index) =>
          !isDefined(answer) || answer.same
            ? parts[index].text
            : answer.translation,
        ),
      ),
      same: sentAnswers.every(({ same }) => same),
      isSent: sentAnswers.length > 0,
    };
  });
};
