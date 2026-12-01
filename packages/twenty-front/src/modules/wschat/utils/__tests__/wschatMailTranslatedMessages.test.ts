import {
  forgetWschatMailTranslatedMessage,
  getWschatMailTranslatedLanguage,
  rememberWschatMailTranslatedMessage,
} from '@/wschat/utils/wschatMailTranslatedMessages';

describe('wschatMailTranslatedMessages', () => {
  beforeEach(() => localStorage.clear());

  it('should remember the last language a message was translated to', () => {
    rememberWschatMailTranslatedMessage('message-1', 'ru');
    rememberWschatMailTranslatedMessage('message-1', 'en');

    expect(getWschatMailTranslatedLanguage('message-1')).toBe('en');
    expect(getWschatMailTranslatedLanguage('message-2')).toBeNull();
  });

  it('should keep only the newest 300 messages', () => {
    for (let index = 0; index < 305; index += 1) {
      rememberWschatMailTranslatedMessage(`message-${index}`, 'ru');
    }

    expect(getWschatMailTranslatedLanguage('message-4')).toBeNull();
    expect(getWschatMailTranslatedLanguage('message-5')).toBe('ru');
    expect(getWschatMailTranslatedLanguage('message-304')).toBe('ru');
  });

  it('should forget a message only for the language it was asked in', () => {
    rememberWschatMailTranslatedMessage('message-1', 'en');
    forgetWschatMailTranslatedMessage('message-1', 'ru');
    expect(getWschatMailTranslatedLanguage('message-1')).toBe('en');

    forgetWschatMailTranslatedMessage('message-1', 'en');
    expect(getWschatMailTranslatedLanguage('message-1')).toBeNull();
  });

  it('should read broken storage as nothing remembered', () => {
    localStorage.setItem('wschat.mail.translatedMessages', '{not json');

    expect(getWschatMailTranslatedLanguage('message-1')).toBeNull();
  });
});
