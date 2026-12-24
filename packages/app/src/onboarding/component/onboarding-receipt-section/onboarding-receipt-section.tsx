import { Text } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { GROUPED_LIST_TITLE_CLASS_NAME } from '../../../@generic/constant/grouped-list-title-class-name.constant';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { useIsAccessibilityTextSize } from '../../../@generic/hook/use-is-accessibility-text-size.hook';
import { cn } from '../../../@generic/utils/cn.util';
import { useOnboardingReceiptRows } from '../../hook/use-onboarding-receipt-rows.hook';

interface Props {
    readonly footer?: string;
}

export const OnboardingReceiptSection = ({ footer }: Props) => {
    const rows = useOnboardingReceiptRows();
    const isAccessibilityTextSize = useIsAccessibilityTextSize();
    const valueAlignClassName = isAccessibilityTextSize ? 'text-left' : 'text-right';

    return (
        <GroupedListSection {...(isDefined(footer) && { footer })}>
            {rows.map(row => (
                <GroupedListRow
                    key={row.label}
                    title={
                        <Text
                            className={cn('text-primary', GROUPED_LIST_TITLE_CLASS_NAME)}
                            maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                        >
                            {row.label}
                        </Text>
                    }
                    right={
                        <Text
                            className={cn('text-secondary-foreground', valueAlignClassName, GROUPED_LIST_TITLE_CLASS_NAME)}
                            numberOfLines={2}
                            maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                        >
                            {row.value}
                        </Text>
                    }
                />
            ))}
        </GroupedListSection>
    );
};
