import { InstrumentTypeEnum, YieldKindEnum } from '@budgie/contracts';
import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import { use } from 'react';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { getTransactionDisplayTitle } from '../../transaction/utils/get-transaction-display-title.util';
import { YIELD_KIND_LABEL } from '../constant/yield-kind-label.constant';
import { YieldScreenContext } from '../context/yield-screen.context';
import { buildYieldPayoutLabels } from '../utils/build-yield-payout-labels.util';
import { getYieldPayoutAccount } from '../utils/get-yield-payout-account.util';
import { joinYieldSubtitle } from '../utils/join-yield-subtitle.util';

import { useFormatYieldPayoutAmount } from './use-format-yield-payout-amount.hook';
import { useYieldPayoutDayLabel } from './use-yield-payout-day-label.hook';
import { useYieldSummary } from './use-yield-summary.hook';

import type { YieldPayoutDateFormatEnum } from '../enum/yield-payout-date-format.enum';
import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

export const useYieldPayoutRowLabels = (
    transaction: TransactionWithRelationsEntityInterface,
    siblings: readonly TransactionWithRelationsEntityInterface[],
    dateFormat: YieldPayoutDateFormatEnum
) => {
    const { t } = useLingui();
    const { screenKey } = use(YieldScreenContext);
    const summary = useYieldSummary();
    const formatNativeAmount = useFormatYieldPayoutAmount(true);
    const formatDayLabel = useYieldPayoutDayLabel();

    const kind = transaction.yieldKind ?? YieldKindEnum.NONE;
    const isTax = kind === YieldKindEnum.TAX;
    const isMerged = isNotEmptyArray(siblings);
    const isScoped = isDefined(screenKey.key.positionAccountId);
    const account = getYieldPayoutAccount(transaction);
    const kindLabel = t(YIELD_KIND_LABEL[kind]);
    const hasNativeDetail = account?.instrument.type === InstrumentTypeEnum.CRYPTO && !isDefined(summary?.displayInstrument);
    const scopedDetail = joinYieldSubtitle([
        hasNativeDetail ? formatNativeAmount(transaction, isTax) : null,
        isTax || (summary?.groups.length ?? 0) > 1 ? kindLabel : null
    ]);

    return buildYieldPayoutLabels({
        isMerged,
        isScoped,
        positionTitle: isScoped
            ? null
            : (summary?.positions.find(position => position.accountId === (transaction.yieldSourceAccountId ?? account?.id))?.title ??
              null),
        sourceTitle: isScoped ? '' : (account?.title ?? ''),
        baseTitle: getTransactionDisplayTitle(transaction) || kindLabel,
        kindLabel,
        dayLabel: formatDayLabel(transaction.operatedAt, dateFormat, isMerged),
        scopedDetail,
        countLabel: t({ message: plural(siblings.length, { one: '# payout', other: '# payouts' }) })
    });
};
