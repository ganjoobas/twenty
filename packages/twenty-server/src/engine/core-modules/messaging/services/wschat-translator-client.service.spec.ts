import {
  WschatTranslatorClientService,
  WschatTranslatorRefusal,
} from 'src/engine/core-modules/messaging/services/wschat-translator-client.service';

const CALLER = { workspaceId: 'workspace-1', memberEmail: 'me@example.com' };

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('WschatTranslatorClientService', () => {
  const environment = process.env;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    process.env = {
      ...environment,
      WSCHAT_AI_BASE_URL: 'https://wschat.test/crm-ai/v1/',
      WSCHAT_AI_API_KEY: 'test-key',
    };
    fetchMock = jest.spyOn(global, 'fetch');
  });

  afterEach(() => {
    process.env = environment;
    fetchMock.mockRestore();
  });

  it('should call the base from the environment with the key and the caller', async () => {
    fetchMock.mockResolvedValue(
      answer(200, { language: 'en', to: 'ru', translation: 'Привет' }),
    );

    expect(
      await new WschatTranslatorClientService().translate(CALLER, {
        text: 'Hello',
        to: 'ru',
      }),
    ).toEqual({ language: 'en', translation: 'Привет' });

    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe('https://wschat.test/crm-ai/v1/translate');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ text: 'Hello', to: 'ru' });
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer test-key',
      'X-WSChat-Workspace-Id': 'workspace-1',
      'X-WSChat-Member-Email': 'me@example.com',
    });
  });

  it.each([
    [
      402,
      { code: 'daily_limit', message: 'Лимит на сегодня исчерпан.' },
      'daily_limit',
    ],
    [422, { message: 'Текст слишком длинный.', errors: { text: [] } }, null],
  ])(
    'should hand a %s refusal with its phrase on',
    async (status, body, code) => {
      fetchMock.mockResolvedValue(answer(status, body));

      const error = await new WschatTranslatorClientService()
        .translate(CALLER, { text: 'Hello', to: 'ru' })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(WschatTranslatorRefusal);
      expect(error).toMatchObject({ status, code, phrase: body.message });
    },
  );

  it('should take a blank translation for an empty one', async () => {
    fetchMock.mockResolvedValue(
      answer(200, { language: 'ru', to: 'ru', translation: ' \n\t ' }),
    );

    expect(
      await new WschatTranslatorClientService().translate(CALLER, {
        text: 'Привет',
        to: 'ru',
      }),
    ).toEqual({ language: 'ru', translation: '' });
  });

  it('should give up the request when the operation is stopped', async () => {
    const operation = new AbortController();

    fetchMock.mockResolvedValue(
      answer(200, { language: 'en', to: 'ru', translation: 'Привет' }),
    );

    await new WschatTranslatorClientService().translate(
      CALLER,
      { text: 'Hello', to: 'ru' },
      operation.signal,
    );
    const [, init] = fetchMock.mock.calls[0];

    expect(init.signal.aborted).toBe(false);
    operation.abort();
    expect(init.signal.aborted).toBe(true);
  });

  it('should treat a gateway refusal without a phrase as a failure', async () => {
    fetchMock.mockResolvedValue(
      answer(401, { error: { code: 'invalid_api_key', message: 'no' } }),
    );

    const error = await new WschatTranslatorClientService()
      .translate(CALLER, { text: 'Hello', to: 'ru' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(WschatTranslatorRefusal);
  });

  it.each([
    ['not JSON', new Response('<html>oops</html>', { status: 200 })],
    ['a list', answer(200, ['Привет'])],
    ['no translation', answer(200, { language: 'en', text: 'Привет' })],
  ])(
    'should fail without the body on an answer that is %s',
    async (_, response) => {
      fetchMock.mockResolvedValue(response);

      const error = await new WschatTranslatorClientService()
        .translate(CALLER, { text: 'Hello', to: 'ru' })
        .catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).toBe(
        'WSChat translator answered an unexpected shape',
      );
    },
  );

  it('should be off on settings that are not an object', async () => {
    fetchMock.mockResolvedValue(answer(200, 'enabled'));

    expect(
      await new WschatTranslatorClientService().getSettings(CALLER),
    ).toBeNull();
  });

  it('should be off without the environment, without a request', async () => {
    delete process.env.WSCHAT_AI_BASE_URL;

    expect(
      await new WschatTranslatorClientService().getSettings(CALLER),
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should read the settings', async () => {
    fetchMock.mockResolvedValue(
      answer(200, {
        enabled: false,
        reason: 'Переводчик выключен.',
        viewerLanguage: null,
        companyLanguage: null,
        clientLanguages: ['en'],
        catalog: [{ code: 'en', name: 'English' }, { code: 7 }],
      }),
    );

    expect(
      await new WschatTranslatorClientService().getSettings(CALLER),
    ).toEqual({
      enabled: false,
      reason: 'Переводчик выключен.',
      viewerLanguage: null,
      clientLanguages: ['en'],
      catalog: [{ code: 'en', name: 'English' }],
    });
  });
});
