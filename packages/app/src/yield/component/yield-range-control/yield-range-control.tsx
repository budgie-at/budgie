import { YieldRangeEnum } from '@budgie/market';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { SegmentedControl } from '../../../@generic/component/segmented-control/segmented-control';
import { HapticPressFeedbackEnum } from '../../../@generic/enum/haptic-press-feedback.enum';
import { useIsLargeText } from '../../../@generic/hook/use-is-large-text.hook';
import { YIELD_RANGE_LABEL } from '../../constant/yield-range-label.constant';
import { YieldScreenContext } from '../../context/yield-screen.context';
import { useYieldRangeChange } from '../../hook/use-yield-range-change.hook';
import { PassiveIncomeSelector } from '../../selector/passive-income.selector';
import { YieldSegmentMenu } from '../yield-segment-menu/yield-segment-menu';

const MENU_LABEL = {
    [YieldRangeEnum.MONTH]: msg`1 month`,
    [YieldRangeEnum.QUARTER]: msg`3 months`,
    [YieldRangeEnum.YEAR]: msg`1 year`,
    [YieldRangeEnum.ALL]: msg`All time`
};

export const YieldRangeControl = () => {
    const { t } = useLingui();
    const isLargeText = useIsLargeText();
    const handleChange = useYieldRangeChange();
    const { requestedKey } = use(YieldScreenContext);

    const segments = Object.values(YieldRangeEnum).map(range => ({
        value: range,
        label: t(YIELD_RANGE_LABEL[range]),
        testID: PassiveIncomeSelector.Range(range)
    }));
    const menuSegments = segments.map(segment => ({ ...segment, label: t(MENU_LABEL[segment.value]) }));
    const currentLabel = t(MENU_LABEL[requestedKey.range]);

    if (isLargeText) {
        return (
            <YieldSegmentMenu
                segments={menuSegments}
                value={requestedKey.range}
                currentLabel={currentLabel}
                accessibilityLabel={t`Range, ${currentLabel}`}
                triggerTestID={PassiveIncomeSelector.RangeMenu}
                onChange={handleChange}
            />
        );
    }

    return (
        <SegmentedControl
            segments={segments}
            value={requestedKey.range}
            onChange={handleChange}
            pressFeedback={HapticPressFeedbackEnum.NONE}
        />
    );
};
