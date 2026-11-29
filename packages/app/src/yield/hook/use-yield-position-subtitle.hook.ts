import { AccountTypeEnum, InstrumentTypeEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';

import { isNotEmptyString } from '@rnw-community/shared';

import { defaultInstrumentAtom } from '../../settings/constants/settings-atoms.constant';

import { useYieldAmountLabel } from './use-yield-amount-label.hook';
import { useYieldDepositSubtitle } from './use-yield-deposit-subtitle.hook';

import type { YieldPositionSummaryInterface } from '@budgie/market';

export const useYieldPositionSubtitle = (
    position: Pick<
        YieldPositionSummaryInterface,
        'accountType' | 'instrumentType' | 'instrumentCode' | 'earned' | 'rewardUnits' | 'tax' | 'accruing' | 'deadline' | 'payoutCount'
    >
): string => {
    const { t } = useLingui();
    const formatAmount = useYieldAmountLabel();
    const { symbol } = useAtomValue(defaultInstrumentAtom);
    const depositSubtitle = useYieldDepositSubtitle(position);

    const { instrumentCode } = position;
    const units = formatAmount(position.rewardUnits);
    const net = formatAmount(position.earned - position.tax, symbol);
    const isRated = position.accountType === AccountTypeEnum.DEPOSIT || position.accountType === AccountTypeEnum.SAVINGS;

    if (position.instrumentType === InstrumentTypeEnum.CRYPTO) {
        return t`${units} ${instrumentCode} earned`;
    }

    if (isRated && isNotEmptyString(depositSubtitle)) {
        return depositSubtitle;
    }

    if (position.instrumentType === InstrumentTypeEnum.FUND) {
        return t`${net} after tax`;
    }

    return t({ message: plural(position.payoutCount, { one: '# payout', other: '# payouts' }) });
};
