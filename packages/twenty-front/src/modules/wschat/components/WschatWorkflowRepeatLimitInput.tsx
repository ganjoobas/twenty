import { FormNumberFieldInput } from '@/object-record/record-field/ui/form-types/components/FormNumberFieldInput';
import { useLingui } from '@lingui/react/macro';
import { useState } from 'react';
import { isDefined } from 'twenty-shared/utils';
import { WSCHAT_WORKFLOW_REPEAT_LIMIT_DEFAULT } from 'twenty-shared/workflow';

type WschatWorkflowRepeatLimitInputProps = {
  value: number | undefined;
  onChange: (value: number) => void;
  readonly?: boolean;
};

export const WschatWorkflowRepeatLimitInput = ({
  value,
  onChange,
  readonly,
}: WschatWorkflowRepeatLimitInputProps) => {
  const { t } = useLingui();
  const [isInvalid, setIsInvalid] = useState(false);

  const handleChange = (newValue: number | string | null) => {
    // An emptied field keeps the last number until a new one is typed
    const isValid =
      typeof newValue === 'number' &&
      Number.isInteger(newValue) &&
      newValue >= 0;

    setIsInvalid(isDefined(newValue) && !isValid);

    if (isValid) {
      onChange(newValue);
    }
  };

  return (
    <FormNumberFieldInput
      label={t({
        message: 'Repeats in a row, at most',
        context: 'wschat.workflow',
      })}
      hint={t({
        message:
          'How many times the workflow may start itself again, directly or through other workflows. Then it stops. Starts by people are not counted.',
        context: 'wschat.workflow',
      })}
      error={
        isInvalid
          ? t({
              message: 'Enter a whole number, 0 or more',
              context: 'wschat.workflow',
            })
          : undefined
      }
      defaultValue={value ?? WSCHAT_WORKFLOW_REPEAT_LIMIT_DEFAULT}
      onChange={handleChange}
      readonly={readonly}
    />
  );
};
