import { UserIconNameEnum, YieldKindEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import { router } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { useLiveAtomValue } from '../../../@generic/hook/use-live-atom-value.hook';
import { isViewOnlyRow } from '../../../@generic/utils/is-view-only-row.util';
import { useGetAccountByIdQuery } from '../../../account/query/use-get-account-by-id.query';
import { YIELD_KIND_LABEL } from '../../../yield/constant/yield-kind-label.constant';
import { yieldPositionAccountIdFamily } from '../../../yield/constant/yield-position-account-id-family-atom.constant';
import { useEditTransactionYield } from '../../hook/use-edit-transaction-yield.hook';
import { findYieldLandingAccount } from '../../utils/find-yield-landing-account.util';
import { TransactionInfoPageSelector } from '../transaction-info-page/transaction-info-page.selector';
import { TransactionInfoRow } from '../transaction-info-row/transaction-info-row';
import { TransactionInfoYieldSourceRow } from '../transaction-info-yield-source-row/transaction-info-yield-source-row';

import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';

interface Props {
    readonly transaction: TransactionWithRelationsEntityInterface;
}

export const TransactionInfoYieldRow = ({ transaction }: Props) => {
    const { t } = useLingui();
    const { openKindPicker, openSourcePicker, hasSourceCandidates } = useEditTransactionYield(transaction);
    const positionId = AsyncResult.getOrElse(useLiveAtomValue(yieldPositionAccountIdFamily(transaction.id)), () => null);
    const { account: source } = useGetAccountByIdQuery(positionId ?? 0);

    const kind = transaction.yieldKind;

    if (!isDefined(kind) || kind === YieldKindEnum.NONE) {
        return null;
    }

    const isViewOnly = isViewOnlyRow(transaction);
    const canPickSource = hasSourceCandidates && !isViewOnly;
    const kindLabel = t(YIELD_KIND_LABEL[kind]);
    const isOwnAccountSource = !isDefined(transaction.yieldSourceAccountId) && positionId === findYieldLandingAccount(transaction)?.id;
    const sourceTitle = isOwnAccountSource ? t`This account` : (source?.title ?? null);

    const handleOpenScreen = () =>
        void router.push({ pathname: '/passive-income', params: isDefined(positionId) ? { position: String(positionId) } : {} });

    return (
        <>
            {isViewOnly ? null : (
                <TransactionInfoRow
                    icon={UserIconNameEnum.Sprout}
                    label={t`Passive income`}
                    value={t`View payouts`}
                    testID={TransactionInfoPageSelector.Row.Yield}
                    onPress={handleOpenScreen}
                />
            )}
            <TransactionInfoRow
                icon={UserIconNameEnum.Tag}
                label={t`Kind`}
                value={kindLabel}
                testID={TransactionInfoPageSelector.Row.YieldKind}
                {...(!isViewOnly && { onPress: openKindPicker })}
            />
            {isViewOnly && !isDefined(sourceTitle) ? null : (
                <TransactionInfoYieldSourceRow
                    sourceTitle={sourceTitle}
                    hasSourceCandidates={canPickSource}
                    onOpenPicker={openSourcePicker}
                />
            )}
        </>
    );
};
