import { ResolverValidationPipe } from 'src/engine/core-modules/graphql/pipes/resolver-validation.pipe';
import { UserInputError } from 'src/engine/core-modules/graphql/utils/graphql-errors.util';
import { MyMailTrashResolver } from 'src/engine/core-modules/messaging/my-mail-trash.resolver';
import {
  MyMailTranslatorResolver,
  TranslateMyMailDraftArgs,
  TranslateMyMailMessageArgs,
} from 'src/engine/core-modules/messaging/my-mail-translator.resolver';
import { MyTimelineThreadsResolver } from 'src/engine/core-modules/messaging/my-timeline-threads.resolver';

const validate = (metatype: object, value: object) =>
  new ResolverValidationPipe().transform(value, {
    type: 'body',
    metatype: metatype as never,
  });

describe('«Почта» resolvers argument checks', () => {
  // Nothing validates arguments globally: each resolver brings the pipe
  it.each([
    ['translator', MyMailTranslatorResolver],
    ['trash', MyMailTrashResolver],
    ['list', MyTimelineThreadsResolver],
  ])('should validate the %s arguments', (_, resolver) => {
    expect(Reflect.getMetadata('__pipes__', resolver)).toContain(
      ResolverValidationPipe,
    );
  });

  it.each(['eng', 'EN', 'pt-BR', '', 'e'])(
    'should refuse the language %j',
    async (to) => {
      await expect(
        validate(TranslateMyMailMessageArgs, {
          messageId: '20202020-0000-4000-8000-000000000001',
          to,
        }),
      ).rejects.toBeInstanceOf(UserInputError);
    },
  );

  it('should refuse a runaway draft and take a normal one', async () => {
    await expect(
      validate(TranslateMyMailDraftArgs, {
        text: 'a'.repeat(200_001),
        to: 'en',
      }),
    ).rejects.toBeInstanceOf(UserInputError);
    await expect(
      validate(TranslateMyMailDraftArgs, { text: 'Hello', to: 'en' }),
    ).resolves.toEqual({ text: 'Hello', to: 'en' });
  });
});
