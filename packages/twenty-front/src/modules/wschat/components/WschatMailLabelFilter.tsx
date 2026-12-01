import { SegmentedControl } from 'twenty-ui/components/input';

import { type WschatMailLabelOption } from '@/wschat/utils/buildWschatMailLabelOptions';

type WschatMailLabelFilterProps = {
  ariaLabel: string;
  options: WschatMailLabelOption[];
  value: string;
  onChange: (value: string) => void;
};

export const WschatMailLabelFilter = ({
  ariaLabel,
  options,
  value,
  onChange,
}: WschatMailLabelFilterProps) => (
  <SegmentedControl
    aria-label={ariaLabel}
    size="sm"
    itemWidth="content"
    value={value}
    onValueChange={onChange}
    options={options.map((option) => ({
      value: option.value,
      label: option.title,
    }))}
  />
);
