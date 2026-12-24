import { Text } from 'react-native';

import { GroupedListRow } from '../../../@generic/component/grouped-list-row/grouped-list-row';
import { ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER } from '../../../@generic/constant/row-primary-max-font-size-multiplier.constant';
import { cn } from '../../../@generic/utils/cn.util';
import { toTrueMinus } from '../../../@generic/utils/to-true-minus.util';
import { useAccountBalanceQuery } from '../../../account/query/use-account-balance.query';
import { getInstitutionAccountTitle } from '../../../account/utils/get-institution-account-title.util';
import { useDisplayFormatDigits } from '../../../i18n/hook/use-display-format-digits.hook';

import type { AccountEntityInterface, ExternalSourceEnum } from '@budgie/contracts';

interface Props {
    readonly account: Pick<AccountEntityInterface, 'id' | 'title'>;
    readonly source: ExternalSourceEnum;
    readonly instrumentSymbol: string;
    readonly testID: string;
}

export const OnboardingBankBalanceRow = ({ account, source, instrumentSymbol, testID }: Props) => {
    const { balance } = useAccountBalanceQuery(account.id);
    const formatDigits = useDisplayFormatDigits();

    const isZero = formatDigits(Math.abs(balance), instrumentSymbol) === formatDigits(0, instrumentSymbol);
    const formattedBalance = isZero ? formatDigits(0, instrumentSymbol) : toTrueMinus(formatDigits(balance, instrumentSymbol));
    const toneClassName = isZero ? 'text-secondary-foreground' : 'text-primary';

    return (
        <GroupedListRow
            testID={testID}
            title={
                <Text maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER} numberOfLines={2} className="text-primary text-[17px]">
                    {getInstitutionAccountTitle(account.title, source)}
                </Text>
            }
            right={
                <Text
                    maxFontSizeMultiplier={ROW_PRIMARY_MAX_FONT_SIZE_MULTIPLIER}
                    numberOfLines={1}
                    className={cn('shrink-0 text-[17px] font-medium tabular-nums text-right', toneClassName)}
                >
                    {formattedBalance}
                </Text>
            }
        />
    );
};
