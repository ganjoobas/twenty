import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { fireEvent, render, screen } from '@testing-library/react';

import { WschatWorkflowRepeatLimitInput } from '@/wschat/components/WschatWorkflowRepeatLimitInput';
import { getWschatWorkflowRepeatText } from '@/wschat/utils/getWschatWorkflowRepeatText';
import { messages as russianMessages } from '~/locales/generated/ru-RU';

const onChange = jest.fn();

const renderInput = (value?: number) => {
  render(
    <I18nProvider i18n={i18n}>
      <WschatWorkflowRepeatLimitInput value={value} onChange={onChange} />
    </I18nProvider>,
  );

  return screen.getByLabelText('Повторов подряд, не больше');
};

beforeAll(() => {
  i18n.load('ru-RU', russianMessages);
  i18n.activate('ru-RU');
});

beforeEach(() => onChange.mockClear());

describe('WschatWorkflowRepeatLimitInput', () => {
  it('shows 10 until the workflow has its own number', () => {
    expect(renderInput()).toHaveValue('10');
  });

  it('saves a new number, 0 included', () => {
    const input = renderInput(5);

    fireEvent.change(input, { target: { value: '' } });
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.change(input, { target: { value: '25' } });

    expect(onChange.mock.calls).toEqual([[0], [25]]);
  });

  it.each(['-1', '1.5'])('refuses %s', (value) => {
    fireEvent.change(renderInput(5), { target: { value } });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Введите целое число от 0',
    );
  });
});

describe('getWschatWorkflowRepeatText', () => {
  it.each([
    [undefined, ''],
    [{ number: 0, limit: 10, isStopped: false }, ''],
    [{ number: 3, limit: 10, isStopped: false }, 'повтор 3 из 10'],
    [
      { number: 10, limit: 10, isStopped: true },
      'остановлен: достигнут предел повторов — 10',
    ],
  ])('%j reads «%s»', (repeat, text) => {
    expect(getWschatWorkflowRepeatText(repeat)).toBe(text);
  });
});
