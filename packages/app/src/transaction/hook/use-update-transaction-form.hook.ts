import {
    Db,
    ExternalSourceEnum,
    TransactionCreateInputInterface,
    TransactionCreateInputSchema,
    TransactionTypeEnum
} from '@budgie/contracts';
import { ReceiptMatchInputInterface, TransactionService, hasIncompleteTransferEntries } from '@budgie/ledger';
import { standardSchemaResolver } from '@hookform/resolvers/standard-schema';
import { i18n } from '@lingui/core';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { NotificationFeedbackType } from 'expo-haptics';
import { useLayoutEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useScreenFlight } from '../../@generic/hook/use-screen-flight.hook';
import { useVibration } from '../../@generic/hook/use-vibration.hook';
import { goBackOrReplace } from '../../@generic/utils/go-back-or-replace.util';
import { toastOnFailure } from '../../@generic/utils/toast-on-failure.util';
import { BROKERAGE_FUNDING_TITLE } from '../../brokerage/constant/brokerage-funding-title.constant';
import { BrokerageService } from '../../brokerage/service/brokerage.service';
import { attachReceipt } from '../../receipt/utils/attach-receipt.util';
import { RecurringRefreshModeEnum } from '../../recurring/enum/recurring-refresh-mode.enum';
import { scheduleRecurringRefresh } from '../../recurring/utils/schedule-recurring-refresh.util';

import { useDeleteTransaction } from './use-delete-transaction.hook';

interface UseTransactionFormConfig {
    readonly schema: typeof TransactionCreateInputSchema;
    readonly transaction: TransactionCreateInputInterface;
    readonly persistedTitle: string;
    readonly id: number;
    readonly receipt?: ReceiptMatchInputInterface | null;
    readonly onAfterSubmit?: (data: TransactionCreateInputInterface) => void;
}

const updateTransactionEffect = (
    id: number,
    transaction: TransactionCreateInputInterface,
    data: TransactionCreateInputInterface,
    receipt: ReceiptMatchInputInterface | null
) =>
    Effect.gen(function* () {
        const transactionService = yield* TransactionService;
        const brokerageService = yield* BrokerageService;
        const brokerageFundingTitle = i18n._(BROKERAGE_FUNDING_TITLE);
        const accountIds = [
            transaction.fromAccountId,
            transaction.toAccountId,
            ...transaction.entries.map(entry => entry.accountId),
            data.fromAccountId,
            data.toAccountId,
            ...data.entries.map(entry => entry.accountId)
        ].filter(isPositiveNumber);
        const fundingEffect =
            transaction.externalSource === ExternalSourceEnum.BROKERAGE_FUNDING
                ? brokerageService.adoptFunding(id, brokerageFundingTitle, accountIds)
                : brokerageService.reconcileFunding(brokerageFundingTitle, accountIds);

        yield* Db.transaction(
            transactionService
                .updateById(id, data, transaction.entries)
                .pipe(Effect.andThen(attachReceipt(receipt, id)), Effect.andThen(fundingEffect))
        );
        yield* scheduleRecurringRefresh(RecurringRefreshModeEnum.RECENT);
    });

export const useUpdateTransactionForm = ({
    id,
    schema,
    transaction,
    persistedTitle,
    receipt = null,
    onAfterSubmit
}: UseTransactionFormConfig) => {
    const { t } = useLingui();
    const transfer = useRef({ original: transaction.type === TransactionTypeEnum.TRANSFER ? transaction : null, unsafe: false });
    const deleteTransaction = useDeleteTransaction();
    const { finishWhenFocused, run } = useScreenFlight();
    const [hapticNotification] = useVibration();

    useLayoutEffect(() => {
        const { original } = transfer.current;
        transfer.current.unsafe ||=
            hasIncompleteTransferEntries(transaction) || (isDefined(original) && transaction.entries.length !== original.entries.length);
    }, [transaction]);

    const form = useForm({
        mode: 'onSubmit',
        values: transaction,
        resolver: standardSchemaResolver(
            Schema.toStandardSchemaV1(
                schema.mapFields(fields => ({ ...fields, title: Schema.Union([fields.title, Schema.Literal(persistedTitle)]) }), {
                    unsafePreserveChecks: true
                })
            )
        )
    });

    const handleGoBack = () => void goBackOrReplace('/');

    const handleSubmit = (data: TransactionCreateInputInterface) =>
        run(
            Effect.suspend(() =>
                transfer.current.unsafe
                    ? Effect.die(new Error(t`Wrong or missing account`))
                    : updateTransactionEffect(id, transfer.current.original ?? transaction, data, receipt)
            ).pipe(
                Effect.tap(() =>
                    Effect.sync(() => {
                        onAfterSubmit?.(data);
                        hapticNotification(NotificationFeedbackType.Success);
                    })
                ),
                Effect.tap(() => finishWhenFocused(handleGoBack)),
                toastOnFailure(t`Could not update transaction.`)
            )
        );

    const handleDelete = () =>
        run(
            Effect.gen(function* () {
                if (yield* deleteTransaction(id)) {
                    yield* finishWhenFocused(handleGoBack);
                }
            })
        );

    return {
        form,
        handleDelete,
        handleSubmit: () => form.handleSubmit(handleSubmit)()
    };
};
