import { readFileSync } from 'fs';
import { join } from 'path';

// Our Russian wording (WSCHAT.md): a Twenty catalog update that brings back the shipped text fails here.
// The image compiles the catalogs from these .po files, so they are what is checked.
const PACKAGES = join(__dirname, '../../../../../..');

const CATALOGS = {
  front: join(PACKAGES, 'twenty-front/src/locales/ru-RU.po'),
  server: join(
    PACKAGES,
    'twenty-server/src/engine/core-modules/i18n/locales/ru-RU.po',
  ),
};

type Translation = [
  context: string | null,
  messageId: string,
  translation: string,
];

const TRANSLATIONS: Record<keyof typeof CATALOGS, Translation[]> = {
  front: [
    [null, 'True', 'Да'],
    [null, 'False', 'Нет'],
    [null, 'True or false', 'Да или нет'],
    [null, 'No {fieldLabel}', 'Не выбрано'],
    [null, 'No {clearLabel}', 'Не выбрано'],
    [null, 'No {label}', 'Не выбрано'],
    [null, 'Create {objectLabelSingular}', 'Создать: {objectLabelSingular}'],
    [null, 'Create {0}', 'Создать: {0}'],
    [null, 'New {0}', 'Новая запись: {0}'],
    [null, 'Update {0}', 'Обновить: {0}'],
    [null, '{0} created', 'Запись создана'],
    [null, '{0} Fields', 'Поля: {0}'],
    [null, '{0} Table', 'Таблица: {0}'],
    [null, 'Add a {objectLabelSingular}', 'Добавить запись'],
    [null, 'Add your first {objectLabel}', 'Добавьте первую запись'],
    [
      null,
      'Use our API or add your first {objectLabel} manually',
      'Добавьте первую запись вручную или через API',
    ],
    [null, 'No {objectLabelSingular} found', 'Ничего не найдено'],
    [null, 'No Deleted {objectLabelSingular} found', 'Удалённых записей нет'],
    [null, 'Untitled {labelSingular}', 'Без названия'],
    [
      null,
      'Set {placeholderForEmptyCell}',
      'Задать: {placeholderForEmptyCell}',
    ],
    [null, 'Delete {relationObjectLabelSingular}', 'Удалить запись'],
    [
      null,
      'Delete Related {relationObjectLabelSingular}',
      'Удалить связанную запись',
    ],
    [null, 'Restore {objectLabel}', 'Восстановить: {objectLabel}'],
    [
      null,
      'Permanently Destroy {objectLabel}',
      'Удалить навсегда: {objectLabel}',
    ],
    [
      null,
      "Are you sure you want to destroy these {0}? They won't be recoverable anymore.",
      'Вы уверены, что хотите уничтожить эти записи? Восстановить их будет нельзя.',
    ],
    [
      null,
      'Are you sure you want to destroy this {0}? It cannot be recovered anymore.',
      'Вы уверены, что хотите уничтожить эту запись? Восстановить её будет нельзя.',
    ],
    [
      null,
      'Are you sure you want to restore these {0}?',
      'Вы уверены, что хотите восстановить эти записи?',
    ],
    [
      null,
      'Are you sure you want to restore this {0}?',
      'Вы уверены, что хотите восстановить эту запись?',
    ],
    [
      null,
      'We match on these fields. If a {0} already exists, we update it. Otherwise, we create a new one.',
      'Мы сопоставляем записи по этим полям. Если такая запись уже есть, мы её обновим, иначе создадим новую.',
    ],
    [
      null,
      'No events have been scheduled with this {objectName} yet.',
      'Запланированных событий пока нет.',
    ],
    [
      null,
      'Set up a Date field on {objectLabel} to create a Calendar',
      'Чтобы создать календарь, добавьте в объект «{objectLabel}» поле «Дата»',
    ],
    [
      null,
      'Set up a Select field on {objectLabel} to create a Kanban',
      'Чтобы создать канбан, добавьте в объект «{objectLabel}» поле «Выбор»',
    ],
    [null, 'linked a {objectLabel}', 'связал(а) запись: {objectLabel}'],
    [null, 'Select {fieldLabel}', 'Выберите значение'],
    [null, 'Select {targetObjectNameSingular}', 'Выберите запись'],
    [null, 'Enter value for {fieldLabel}', 'Введите значение'],
    [null, 'Created {objectLabel}', 'Создано: {objectLabel}'],
    [null, 'Creating {objectLabel}', 'Создание: {objectLabel}'],
    [null, 'Deleted {objectLabel}', 'Удалено: {objectLabel}'],
    [null, 'Deleting {objectLabel}', 'Удаление: {objectLabel}'],
    [null, 'Found {objectLabel}', 'Найдено: {objectLabel}'],
    [null, 'Finding {objectLabel}', 'Поиск: {objectLabel}'],
    [null, 'Grouped {objectLabel}', 'Сгруппировано: {objectLabel}'],
    [null, 'Grouping {objectLabel}', 'Группировка: {objectLabel}'],
    [null, 'Merged {objectLabel}', 'Объединено: {objectLabel}'],
    [null, 'Merging {objectLabel}', 'Объединение: {objectLabel}'],
    [null, 'Searched {objectLabel}', 'Выполнен поиск: {objectLabel}'],
    [null, 'Searching {objectLabel}', 'Выполняется поиск: {objectLabel}'],
    [null, 'Updated {objectLabel}', 'Обновлено: {objectLabel}'],
    [null, 'Updating {objectLabel}', 'Обновление: {objectLabel}'],
    [null, 'Upserted {objectLabel}', 'Добавлено/обновлено: {objectLabel}'],
    [null, 'Upserting {objectLabel}', 'Добавление/обновление: {objectLabel}'],
    [null, 'Delete {objectLabel}', 'Удалить: {objectLabel}'],
    [null, 'Edit {objectLabel}', 'Редактировать: {objectLabel}'],
    [null, 'See {objectLabel}', 'Посмотреть: {objectLabel}'],
    [null, 'Destroy {objectLabel}', 'Уничтожить: {objectLabel}'],
    [null, 'Count true', 'Подсчитать «Да»'],
    [null, 'Count false', 'Подсчитать «Нет»'],
    [null, 'Probability of true', 'Вероятность «Да»'],
    ['Field type', 'True/False', 'Да/Нет'],
    [null, 'Is not null', 'Задано'],
    ['Field type', 'Array', 'Массив'],
    [
      null,
      'Run a workflow and return here to view its executions',
      'Запустите рабочий процесс и вернитесь сюда, чтобы увидеть его запуски',
    ],
    // The fork's mail page (WSCHAT.md, «Почта»)
    ['wschat.mail', 'Mail', 'Почта'],
    ['wschat.mail', 'Inbox', 'Входящие'],
    ['wschat.mail', 'Sent', 'Отправленные'],
    ['wschat.mail', 'All', 'Все'],
    ['wschat.mail', 'Write', 'Написать'],
    ['wschat.mail', 'Primary', 'Несортированные'],
    ['wschat.mail', 'Promotions', 'Промоакции'],
    ['wschat.mail', 'Social', 'Соцсети'],
    ['wschat.mail', 'Updates', 'Оповещения'],
    ['wschat.mail', 'Forums', 'Форумы'],
    ['wschat.mail', 'Sort inbox', 'Разметка входящих'],
    ['wschat.mail', 'To myself', 'Себе'],
    ['wschat.mail', '(no subject)', '(без темы)'],
    ['wschat.mail', 'Trash', 'Корзина'],
    ['wschat.mail', 'Delete', 'Удалить'],
    ['wschat.mail', 'Restore', 'Восстановить'],
    ['wschat.mail', 'Delete conversation?', 'Удалить переписку?'],
    [
      'wschat.mail',
      'It goes to the trash and can be restored from there. The trash keeps it for {days}.',
      'Переписка попадёт в корзину, оттуда её можно вернуть. Срок хранения в корзине — {days}.',
    ],
    [
      'wschat.mail',
      'In the mailbox, the message goes to its own trash too.',
      'В почтовом ящике письмо тоже попадёт в его корзину.',
    ],
    ['wschat.mail', 'Only in CRM', 'Только в CRM'],
    ['wschat.mail', 'In the mailbox too', 'И в почтовом ящике'],
    [
      'wschat.mail',
      'Mail stays in the trash for {days}, then it is deleted for good.',
      'Письма хранятся в корзине {days}, потом удаляются навсегда.',
    ],
    [
      'wschat.mail',
      'Deleted only in the CRM: this mailbox cannot be changed from here.',
      'Удалено только в CRM: этот ящик отсюда не изменить.',
    ],
    [
      'wschat.mail',
      'The mailbox has no trash folder.',
      'В почтовом ящике не нашлась корзина.',
    ],
    [
      'wschat.mail',
      'The mail server refused to move the message.',
      'Почтовый сервер не дал переместить письмо.',
    ],
    [
      'wschat.mail',
      'Could not connect to the mailbox. Try again later.',
      'Не удалось подключиться к почтовому ящику. Попробуйте позже.',
    ],
    [
      'wschat.mail',
      'Restored in the CRM; the message is no longer in the mailbox.',
      'Восстановлено в CRM, но в почтовом ящике письма уже нет.',
    ],
    [
      'wschat.mail',
      'This conversation is not in your mailboxes',
      'В ваших ящиках этой переписки нет',
    ],
    ['wschat.mail', 'Moved to the trash', 'Перенесено в корзину'],
    ['wschat.mail', 'Restored', 'Восстановлено'],
    ['wschat.mail', 'Not everything was deleted', 'Не всё удалось удалить'],
    [
      'wschat.mail',
      'Not everything was restored',
      'Не всё удалось восстановить',
    ],
    [
      'wschat.mail',
      'The message is no longer where it was in the mailbox. You can delete it only in the CRM.',
      'Письмо в почтовом ящике уже не на прежнем месте. Его можно удалить только в CRM.',
    ],
    ['wschat.mail', 'The trash is empty', 'Корзина пуста'],
    [
      'wschat.mail',
      'This mailbox cannot be changed from here. You can delete it only in the CRM.',
      'Этот ящик отсюда изменить нельзя. Переписку можно удалить только в CRM.',
    ],
    [
      'wschat.mail',
      'Restored only in the CRM: take the message out of the trash in your mail app.',
      'Восстановлено только в CRM: верните письмо из корзины в самой почте.',
    ],
    ['wschat.mail', 'Translate → {language}', 'Перевести → {language}'],
    ['wschat.mail', 'Other language', 'Другой язык'],
    ['wschat.mail', 'Translating…', 'Переводим…'],
    ['wschat.mail', 'Translation', 'Перевод'],
    ['wschat.mail', 'Show original', 'Показать оригинал'],
    ['wschat.mail', 'Show translation', 'Показать перевод'],
    ['wschat.mail', 'Subject', 'Тема'],
    [
      'wschat.mail',
      'This message is long, only its beginning was translated.',
      'Письмо длинное — переведено начало.',
    ],
    [
      'wschat.mail',
      'This message is already in this language ({language}).',
      'Письмо уже на этом языке ({language}).',
    ],
    [
      'wschat.mail',
      'This text is already in this language ({language}).',
      'Текст уже на этом языке ({language}).',
    ],
    [
      'wschat.mail',
      'The text is long, only its beginning was translated.',
      'Текст длинный — переведено начало.',
    ],
    ['wschat.mail', 'Restore my text', 'Вернуть мой текст'],
    [
      'wschat.mail',
      'No connection to the server, the translation failed.',
      'Нет связи с сервером — перевод не получился.',
    ],
    ['wschat.mail', 'Could not translate.', 'Не удалось перевести.'],
    [
      'wschat.mail',
      'Not all messages were processed. Try again.',
      'Не все письма обработаны — попробуйте ещё раз.',
    ],
    [
      'wschat.mail',
      'The text changed while it was being translated, press again.',
      'Текст изменился, пока шёл перевод — нажмите ещё раз.',
    ],
    [
      'wschat.mail',
      'The text has inserts the translation would not keep. Remove them or translate the text before the insert.',
      'В тексте есть вставки, которые перевод не сохранит. Уберите их или переведите текст до вставки.',
    ],
    [
      'wschat.workflow',
      'Repeats in a row, at most',
      'Повторов подряд, не больше',
    ],
    [
      'wschat.workflow',
      'repeat {number} of {limit}',
      'повтор {number} из {limit}',
    ],
    [
      'wschat.workflow',
      'stopped, repeat limit reached: {limit}',
      'остановлен: достигнут предел повторов — {limit}',
    ],
    [
      'wschat.ai',
      "AI answers are paid from your company's AI balance. Spending — in WSChat: AI → Balance and spending.",
      'Ответы AI оплачиваются с AI-баланса компании. Расход — в WSChat: AI → Баланс и расход.',
    ],
    [
      null,
      'To write, connect a mailbox that can send (SMTP)',
      'Чтобы писать, подключите ящик с отправкой (SMTP)',
    ],
    [null, 'Connect a mailbox', 'Подключите почтовый ящик'],
    [
      null,
      'Your incoming and sent mail will show up here.',
      'Здесь появятся входящие и отправленные письма.',
    ],
    [null, 'Connect mailbox', 'Подключить ящик'],
    [null, 'Finish setting up your mailbox', 'Завершите настройку ящика'],
    [
      null,
      'Choose what to import, and mail will start coming in.',
      'Выберите, что загружать, и почта начнёт приходить.',
    ],
    [null, 'Finish setup', 'Завершить настройку'],
    [null, 'Mail is loading…', 'Почта загружается…'],
    [
      null,
      'Messages will show up here as soon as they are imported.',
      'Письма появятся здесь, как только загрузятся.',
    ],
    [null, 'No mail yet', 'Писем пока нет'],
    [null, "We couldn't load your mail", 'Не удалось загрузить почту'],
    [
      null,
      'Find a message: subject, name, address',
      'Найти письмо: тема, имя, адрес',
    ],
    [null, 'No mail found', 'Ничего не найдено'],
  ],
  server: [
    [
      'commandMenuItem.label',
      'Create {objectLabelSingular}',
      'Создать: {objectLabelSingular}',
    ],
    ['commandMenuItem.label', 'Delete {objectLabel}', 'Удалить: {objectLabel}'],
    [
      'commandMenuItem.shortLabel',
      'Deleted {objectLabelPlural}',
      'Удалённые: {objectLabelPlural}',
    ],
    ['commandMenuItem.label', 'Export {objectLabel}', 'Экспорт: {objectLabel}'],
    [
      'commandMenuItem.label',
      'Go to {objectLabelPlural}',
      'Перейти: {objectLabelPlural}',
    ],
    [
      'commandMenuItem.label',
      'Hide deleted {objectLabelPlural}',
      'Скрыть удалённые: {objectLabelPlural}',
    ],
    [
      'commandMenuItem.label',
      'Import {objectLabelPlural}',
      'Импорт: {objectLabelPlural}',
    ],
    [
      'commandMenuItem.label',
      'Merge {objectLabelPlural}',
      'Объединить: {objectLabelPlural}',
    ],
    [
      'commandMenuItem.label',
      'Merge with Another {objectLabelSingular}',
      'Объединить с другой записью',
    ],
    [
      'commandMenuItem.label',
      'Navigate to next {objectLabelSingular}',
      'Следующая запись',
    ],
    [
      'commandMenuItem.label',
      'Navigate to previous {objectLabelSingular}',
      'Предыдущая запись',
    ],
    [
      'commandMenuItem.label',
      'Permanently destroy {objectLabel}',
      'Удалить навсегда: {objectLabel}',
    ],
    [
      'commandMenuItem.label',
      'Restore {objectLabel}',
      'Восстановить: {objectLabel}',
    ],
    [
      'commandMenuItem.label',
      'See deleted {objectLabelPlural}',
      'Показать удалённые: {objectLabelPlural}',
    ],
    [
      'commandMenuItem.label',
      'Update {objectLabelPlural}',
      'Обновить: {objectLabelPlural}',
    ],
    [null, 'Count true', 'Подсчитать «Да»'],
    [null, 'Count false', 'Подсчитать «Нет»'],
  ],
};

const escapePo = (text: string) =>
  text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');

const findTranslation = (
  catalog: string,
  [context, messageId]: Translation,
) => {
  const blocks = catalog
    .split('\n\n')
    .filter(
      (block) =>
        block.includes(`\nmsgid "${escapePo(messageId)}"\n`) &&
        (context === null
          ? !block.includes('msgctxt ')
          : block.includes(`msgctxt "${context}"\n`)),
    );

  return blocks.length === 1
    ? blocks[0].match(/\nmsgstr "((?:[^"\\]|\\.)*)"/)?.[1]
    : `${blocks.length} entries`;
};

describe.each(Object.keys(CATALOGS) as (keyof typeof CATALOGS)[])(
  'Russian %s catalog',
  (catalogName) => {
    const catalog = readFileSync(CATALOGS[catalogName], 'utf8');

    it.each(TRANSLATIONS[catalogName])(
      '%s %s reads «%s»',
      (context, messageId, translation) => {
        expect(
          findTranslation(catalog, [context, messageId, translation]),
        ).toBe(escapePo(translation));
      },
    );
  },
);
