import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import { isNonEmptyString } from '@sniptt/guards';

// Same subcode as the server's MY_MAIL_TRANSLATOR_REFUSED_SUBCODE
const WSCHAT_TRANSLATOR_REFUSED_SUBCODE = 'WSCHAT_TRANSLATOR_REFUSED';

export type WschatMailTranslationFailure =
  // WSChat's own phrase for the person, shown as it came
  | { kind: 'refused'; message: string }
  | { kind: 'failed' }
  | { kind: 'offline' };

export const getWschatMailTranslationFailure = (
  error: unknown,
): WschatMailTranslationFailure => {
  if (CombinedGraphQLErrors.is(error)) {
    const [firstError] = error.errors;

    return firstError?.extensions?.subCode ===
      WSCHAT_TRANSLATOR_REFUSED_SUBCODE && isNonEmptyString(firstError.message)
      ? { kind: 'refused', message: firstError.message }
      : { kind: 'failed' };
  }

  return ServerError.is(error) ? { kind: 'failed' } : { kind: 'offline' };
};
