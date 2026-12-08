import { useLingui } from '@lingui/react/macro';

import { SegmentedControl } from '../../../@generic/component/segmented-control/segmented-control';
import { WealthRangeEnum } from '../../enum/wealth-range.enum';
import { WealthSelector } from '../../selector/wealth.selector';

interface Props {
    readonly value: WealthRangeEnum;
    readonly onChange: (range: WealthRangeEnum) => void;
    readonly disabled: boolean;
}

export const WealthRangeControl = ({ value, onChange, disabled }: Props) => {
    const { t } = useLingui();

    const segments = [
        { value: WealthRangeEnum.MONTH, testID: WealthSelector.Range(WealthRangeEnum.MONTH), label: t`1M` },
        { value: WealthRangeEnum.THREE_MONTHS, testID: WealthSelector.Range(WealthRangeEnum.THREE_MONTHS), label: t`3M` },
        { value: WealthRangeEnum.YEAR_TO_DATE, testID: WealthSelector.Range(WealthRangeEnum.YEAR_TO_DATE), label: t`YTD` },
        { value: WealthRangeEnum.YEAR, testID: WealthSelector.Range(WealthRangeEnum.YEAR), label: t`1Y` },
        { value: WealthRangeEnum.ALL, testID: WealthSelector.Range(WealthRangeEnum.ALL), label: t`All` }
    ];

    return <SegmentedControl segments={segments} value={value} disabled={disabled} onChange={onChange} />;
};
