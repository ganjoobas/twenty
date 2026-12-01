import { Injectable, Logger } from '@nestjs/common';

import { isNonEmptyString, isObject, isString } from '@sniptt/guards';
import { isDefined } from 'twenty-shared/utils';

import {
  MY_MAIL_TRANSLATION_PART_TIMEOUT_MS,
  MY_MAIL_TRANSLATOR_SETTINGS_TIMEOUT_MS,
} from 'src/engine/core-modules/messaging/constants/my-mail-translator.constants';

export type WschatTranslatorCaller = {
  workspaceId: string;
  memberEmail: string;
};

export type WschatTranslatorSettings = {
  enabled: boolean;
  reason: string | null;
  viewerLanguage: string | null;
  clientLanguages: string[];
  catalog: { code: string; name: string }[];
};

export type WschatTranslatedPart = {
  language: string | null;
  // Empty when the text is already in the target language
  translation: string;
};

// A 4xx WSChat words for the person itself (`message`); `code` is absent on a field validation error
export class WschatTranslatorRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    readonly phrase: string,
  ) {
    super(`WSChat translator refused with ${status} ${code ?? ''}`.trim());
  }
}

const readJsonObject = async (
  response: Response,
): Promise<Record<string, unknown> | null> => {
  const body: unknown = await response.json().catch(() => null);

  return isObject(body) && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : null;
};

const asNullableString = (value: unknown): string | null =>
  isNonEmptyString(value) ? value : null;

// The same base and key as the AI catalogue's `{{WSCHAT_AI_BASE_URL}}`: plain environment variables
const readEndpoint = (): { baseUrl: string; apiKey: string } | null => {
  const baseUrl = process.env.WSCHAT_AI_BASE_URL;
  const apiKey = process.env.WSCHAT_AI_API_KEY;

  if (!isNonEmptyString(baseUrl) || !isNonEmptyString(apiKey)) {
    return null;
  }

  return { baseUrl: baseUrl.replace(/\/+$/, ''), apiKey };
};

@Injectable()
export class WschatTranslatorClientService {
  private readonly logger = new Logger(WschatTranslatorClientService.name);

  // null: not configured, unreachable or an answer that cannot be read; the translator is then off
  async getSettings(
    caller: WschatTranslatorCaller,
  ): Promise<WschatTranslatorSettings | null> {
    try {
      const response = await this.request(caller, '/translator', {
        method: 'GET',
        timeoutMs: MY_MAIL_TRANSLATOR_SETTINGS_TIMEOUT_MS,
      });

      if (!isDefined(response)) {
        return null;
      }

      if (!response.ok) {
        await response.body?.cancel();
        this.logger.warn(
          `WSChat translator settings answered ${response.status}`,
        );

        return null;
      }

      const body = await readJsonObject(response);

      if (!isDefined(body)) {
        this.logger.warn('WSChat translator settings answered no object');

        return null;
      }

      return {
        enabled: body.enabled === true,
        reason: asNullableString(body.reason),
        viewerLanguage: asNullableString(body.viewerLanguage),
        clientLanguages: Array.isArray(body.clientLanguages)
          ? body.clientLanguages.filter(isNonEmptyString)
          : [],
        catalog: Array.isArray(body.catalog)
          ? body.catalog.flatMap((entry: Record<string, unknown>) =>
              isNonEmptyString(entry?.code) && isNonEmptyString(entry?.name)
                ? [{ code: entry.code, name: entry.name }]
                : [],
            )
          : [],
      };
    } catch (error) {
      this.logger.warn(
        `WSChat translator settings failed: ${error?.name ?? 'Error'}`,
      );

      return null;
    }
  }

  async translate(
    caller: WschatTranslatorCaller,
    { text, to }: { text: string; to: string },
    signal?: AbortSignal,
  ): Promise<WschatTranslatedPart> {
    const response = await this.request(caller, '/translate', {
      method: 'POST',
      body: JSON.stringify({ text, to }),
      timeoutMs: MY_MAIL_TRANSLATION_PART_TIMEOUT_MS,
      signal,
    });

    if (!isDefined(response)) {
      throw new Error('WSChat translator is not configured');
    }

    if (!response.ok) {
      const body = await readJsonObject(response);
      const code = asNullableString(body?.code);

      // The gateway's own refusals (401, 403 address_not_allowed, 404) come OpenAI-shaped, without `message`
      if (
        response.status >= 400 &&
        response.status < 500 &&
        isNonEmptyString(body?.message)
      ) {
        throw new WschatTranslatorRefusal(response.status, code, body.message);
      }

      const gatewayCode = asNullableString(
        (body?.error as Record<string, unknown> | undefined)?.code,
      );

      this.logger.warn(
        `WSChat translator answered ${response.status} ${gatewayCode ?? code ?? ''}`.trim(),
      );
      throw new Error(`WSChat translator answered ${response.status}`);
    }

    const body = await readJsonObject(response);

    // The body itself never goes to an error or a log: it may carry the translated mail
    if (!isDefined(body) || !isString(body.translation)) {
      throw new Error('WSChat translator answered an unexpected shape');
    }

    return {
      language: asNullableString(body.language),
      // Blank is what WSChat means by empty: already in `to`, never a body to show
      translation: body.translation.trim() === '' ? '' : body.translation,
    };
  }

  private async request(
    { workspaceId, memberEmail }: WschatTranslatorCaller,
    path: string,
    {
      method,
      body,
      timeoutMs,
      signal,
    }: {
      method: 'GET' | 'POST';
      body?: string;
      timeoutMs: number;
      signal?: AbortSignal;
    },
  ): Promise<Response | null> {
    const endpoint = readEndpoint();

    if (!isDefined(endpoint)) {
      return null;
    }

    return fetch(`${endpoint.baseUrl}${path}`, {
      method,
      body,
      redirect: 'error',
      signal: isDefined(signal)
        ? AbortSignal.any([AbortSignal.timeout(timeoutMs), signal])
        : AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${endpoint.apiKey}`,
        'X-WSChat-Workspace-Id': workspaceId,
        'X-WSChat-Member-Email': memberEmail,
        ...(isDefined(body) ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  }
}
