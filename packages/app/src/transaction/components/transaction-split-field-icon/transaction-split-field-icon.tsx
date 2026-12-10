import { TransactionCreateInputInterface, UserIconNameEnum } from '@budgie/contracts';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { useFormContext, useWatch } from 'react-hook-form';

import { isPositiveNumber } from '@rnw-community/shared';

import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { TransactionFieldIcon } from '../transaction-field-icon/transaction-field-icon';
import { TransactionFieldIconsSelector } from '../transaction-field-icons/transaction-field-icons.selector';

import type { EmptyFn } from '@rnw-community/shared';

interface Props {
    readonly splitEntryCount: number;
    readonly onPress: EmptyFn;
}

export const TransactionSplitFieldIcon = ({ splitEntryCount, onPress }: Props) => {
    const { t } = useLingui();
    const { control } = useFormContext<TransactionCreateInputInterface>();
    const amount = useWatch({ control, name: 'amount' });
    const isAmountPositive = isPositiveNumber(amount);

    const isSplitActive = splitEntryCount > 1;
    const splitValue = isSplitActive
        ? t({
              message: plural(splitEntryCount, {
                  one: '# item',
                  other: '# items'
              })
          })
        : void 0;
    if (!isAmountPositive && !isSplitActive) {
        return null;
    }

    return (
        <GroupedListSection>
            <TransactionFieldIcon
                icon={UserIconNameEnum.Split}
                label={t`Split`}
                value={splitValue}
                onPress={onPress}
                testID={TransactionFieldIconsSelector.Split}
            />
        </GroupedListSection>
    );
};
