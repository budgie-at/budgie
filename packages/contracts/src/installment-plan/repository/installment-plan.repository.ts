import { and, asc, between, eq, inArray, isNotNull, isNull, notInArray } from 'drizzle-orm';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined, isNotEmptyArray, isPositiveNumber } from '@rnw-community/shared';

import { transactionFilters } from '../../@generic/repository/base-transaction-filter.repository';
import { Db } from '../../@generic/service/db.service';
import { AccountBalanceRepository } from '../../account-balance/repository/account-balance.repository';
import { AccountDebtTypeEnum } from '../../account/enum/account-debt-type.enum';
import { ExternalSourceEnum } from '../../account/enum/external-source.enum';
import { AccountRepository } from '../../account/repository/account.repository';
import { DebtEventDirectionEnum } from '../../debt-event/enum/debt-event-direction.enum';
import { DebtEventSourceEnum } from '../../debt-event/enum/debt-event-source.enum';
import { DebtEventRepository } from '../../debt-event/repository/debt-event.repository';
import { DebtEventEntityTable } from '../../debt-event/table/debt-event-entity.table';
import { TransactionEntryEntityTable } from '../../transaction-entry/table/transaction-entry-entity.table';
import { TransactionTypeEnum } from '../../transaction/enum/transaction-type.enum';
import { TransactionEntityTable } from '../../transaction/table/transaction-entity.table';
import { INSTALLMENT_AMOUNT_TOLERANCE } from '../constant/installment-amount-tolerance.constant';
import { getInstallmentDueDate } from '../utils/get-installment-due-date.util';

import type { DB } from '../../@generic/type/db.type';
import type { AccountEntityInterface } from '../../account/entity/account-entity.interface';
import type { DebtEventEntityInterface } from '../../debt-event/entity/debt-event-entity.interface';
import type { InstallmentPlanScheduleInterface } from '../interface/installment-plan-schedule.interface';
import type { SQL } from 'drizzle-orm';

export class InstallmentPlanRepository extends Context.Service<InstallmentPlanRepository>()('@budgie/contracts/InstallmentPlanRepository', {
    make: Effect.gen(function* () {
        const debtEventRepository = yield* DebtEventRepository;
        const accountRepository = yield* AccountRepository;
        const accountBalanceRepository = yield* AccountBalanceRepository;

        const partFields = {
            transactionId: TransactionEntityTable.id,
            entryId: TransactionEntryEntityTable.id,
            accountId: TransactionEntryEntityTable.accountId,
            categoryId: TransactionEntryEntityTable.categoryId,
            categorySource: TransactionEntryEntityTable.categorySource,
            operatedAt: TransactionEntityTable.operatedAt,
            title: TransactionEntityTable.title,
            externalSource: TransactionEntityTable.externalSource,
            consolidationType: TransactionEntityTable.consolidationType,
            amount: DebtEventEntityTable.amount
        };

        const selectParts = (db: DB, debtAccountCondition: SQL) =>
            db
                .select({ debtAccountId: DebtEventEntityTable.debtAccountId, ...partFields })
                .from(DebtEventEntityTable)
                .innerJoin(TransactionEntityTable, eq(TransactionEntityTable.id, DebtEventEntityTable.transactionId))
                .innerJoin(
                    TransactionEntryEntityTable,
                    and(
                        eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                        transactionFilters.buildPrimaryLedgerEntryCondition()
                    )
                )
                .where(
                    and(
                        debtAccountCondition,
                        eq(DebtEventEntityTable.direction, DebtEventDirectionEnum.CLOSE),
                        isNull(DebtEventEntityTable.deletedAt),
                        isNull(TransactionEntityTable.deletedAt)
                    )
                )
                .orderBy(asc(TransactionEntityTable.operatedAt), asc(TransactionEntityTable.id));

        const findParts = (debtAccountId: number) =>
            Db.query(db => selectParts(db, eq(DebtEventEntityTable.debtAccountId, debtAccountId))).pipe(
                Effect.map(rows => rows.map(({ debtAccountId: _, ...part }) => part))
            );

        const findPartsByAccountIds = (debtAccountIds: readonly number[]) =>
            isNotEmptyArray(debtAccountIds)
                ? Db.query(db => selectParts(db, inArray(DebtEventEntityTable.debtAccountId, [...debtAccountIds])))
                : Effect.succeed([]);

        const groupByDebtAccountId = <TRow extends { readonly debtAccountId: number }>(rows: readonly TRow[]): Map<number, TRow[]> => {
            const grouped = new Map<number, TRow[]>();

            for (const row of rows) {
                const existing = grouped.get(row.debtAccountId);

                if (isDefined(existing)) {
                    existing.push(row);
                } else {
                    grouped.set(row.debtAccountId, [row]);
                }
            }

            return grouped;
        };

        const buildSchedule = (
            account: Pick<AccountEntityInterface, 'instrumentId'> & { readonly installmentCount: number },
            progress: { readonly totalAmount: number; readonly paidAmount: number; readonly outstandingAmount: number } | undefined,
            parts: readonly { readonly operatedAt: Date; readonly externalSource: ExternalSourceEnum | null }[],
            openingEvents: readonly Pick<DebtEventEntityInterface, 'operatedAt'>[]
        ): InstallmentPlanScheduleInterface => {
            const { installmentCount } = account;
            const firstPart = parts.at(0);
            const anchorAt = firstPart?.operatedAt ?? openingEvents.at(0)?.operatedAt;
            const latestPart = parts.at(-1);
            const totalAmount = progress?.totalAmount ?? 0;
            const paidAmount = progress?.paidAmount ?? 0;
            const remainingAmount = progress?.outstandingAmount ?? 0;
            const regularAmount = Math.round(totalAmount / installmentCount);
            const isOpen = isPositiveNumber(remainingAmount);
            const isFlexiblePlan =
                isDefined(firstPart) && isDefined(latestPart) && firstPart.externalSource !== ExternalSourceEnum.MONOBANK;
            const isLastPart = isFlexiblePlan
                ? remainingAmount <= regularAmount + INSTALLMENT_AMOUNT_TOLERANCE
                : parts.length >= installmentCount - 1;
            const nextAmount = isLastPart ? remainingAmount : Math.min(regularAmount, remainingAmount);
            const paidCount =
                isFlexiblePlan && isPositiveNumber(regularAmount)
                    ? Math.min(installmentCount, Math.floor((paidAmount + INSTALLMENT_AMOUNT_TOLERANCE) / regularAmount))
                    : parts.length;
            const flexibleMonthOffset = isFlexiblePlan
                ? Math.max(
                      1,
                      (latestPart.operatedAt.getFullYear() - firstPart.operatedAt.getFullYear()) * 12 +
                          latestPart.operatedAt.getMonth() -
                          firstPart.operatedAt.getMonth() +
                          1
                  )
                : null;
            const monthOffset = flexibleMonthOffset ?? (isDefined(firstPart) ? parts.length : 1);

            return {
                installmentCount,
                paidCount,
                totalAmount,
                paidAmount,
                remainingAmount,
                nextDueAt: isOpen && isDefined(anchorAt) ? getInstallmentDueDate(anchorAt, monthOffset) : null,
                nextAmount: isOpen ? nextAmount : null,
                instrumentId: account.instrumentId
            };
        };

        return {
            findParts,
            findCandidates: (accountId: number, from: Date, to: Date) =>
                Db.query(db =>
                    db
                        .select({
                            transactionId: TransactionEntityTable.id,
                            operatedAt: TransactionEntityTable.operatedAt,
                            title: TransactionEntityTable.title,
                            externalSource: TransactionEntityTable.externalSource,
                            amount: TransactionEntryEntityTable.amount
                        })
                        .from(TransactionEntityTable)
                        .innerJoin(
                            TransactionEntryEntityTable,
                            and(
                                eq(TransactionEntryEntityTable.transactionId, TransactionEntityTable.id),
                                transactionFilters.buildCategorizableEntryCondition()
                            )
                        )
                        .where(
                            and(
                                transactionFilters.buildVisibleTransactionCondition(),
                                eq(TransactionEntityTable.type, TransactionTypeEnum.EXPENSE),
                                eq(TransactionEntryEntityTable.accountId, accountId),
                                between(TransactionEntityTable.operatedAt, from, to),
                                notInArray(
                                    TransactionEntityTable.id,
                                    db
                                        .select({ transactionId: DebtEventEntityTable.transactionId })
                                        .from(DebtEventEntityTable)
                                        .where(and(isNotNull(DebtEventEntityTable.transactionId), isNull(DebtEventEntityTable.deletedAt)))
                                )
                            )
                        )
                ),
            getSchedule: Effect.fn('InstallmentPlanRepository.getSchedule')(function* (accountId: number) {
                const account = yield* accountRepository.findById(accountId);

                if (
                    !isDefined(account) ||
                    account.debtType !== AccountDebtTypeEnum.INSTALLMENT ||
                    !isPositiveNumber(account.installmentCount)
                ) {
                    return null;
                }

                const { progressRows, parts, openingEvents } = yield* Effect.all(
                    {
                        progressRows: accountBalanceRepository.getDebtAccountProgressByAccountId(accountId),
                        parts: findParts(accountId),
                        openingEvents: debtEventRepository.findByAccountIdAndSource(accountId, DebtEventSourceEnum.OPENING)
                    },
                    { concurrency: 'unbounded' }
                );

                return buildSchedule(
                    { instrumentId: account.instrumentId, installmentCount: account.installmentCount },
                    progressRows.at(0),
                    parts,
                    openingEvents
                );
            }),
            getSchedulesForAccounts: Effect.fn('InstallmentPlanRepository.getSchedulesForAccounts')(function* (
                accounts: readonly Pick<AccountEntityInterface, 'id' | 'debtType' | 'installmentCount' | 'instrumentId'>[]
            ) {
                const installmentAccounts = accounts.flatMap(account =>
                    account.debtType === AccountDebtTypeEnum.INSTALLMENT && isPositiveNumber(account.installmentCount)
                        ? [{ ...account, installmentCount: account.installmentCount }]
                        : []
                );

                if (!isNotEmptyArray(installmentAccounts)) {
                    return new Map<number, InstallmentPlanScheduleInterface>();
                }

                const accountIds = installmentAccounts.map(account => account.id);
                const { progressRows, partsRows, openingEvents } = yield* Effect.all(
                    {
                        progressRows: accountBalanceRepository.getDebtAccountProgressByAccountIds(accountIds),
                        partsRows: findPartsByAccountIds(accountIds),
                        openingEvents: debtEventRepository.findByAccountIdsAndSource(accountIds, DebtEventSourceEnum.OPENING)
                    },
                    { concurrency: 'unbounded' }
                );

                const progressByAccountId = new Map(progressRows.map(row => [row.accountId, row]));
                const partsByAccountId = groupByDebtAccountId(partsRows);
                const openingByAccountId = groupByDebtAccountId(openingEvents);

                return new Map(
                    installmentAccounts.map(account => [
                        account.id,
                        buildSchedule(
                            account,
                            progressByAccountId.get(account.id),
                            partsByAccountId.get(account.id) ?? [],
                            openingByAccountId.get(account.id) ?? []
                        )
                    ])
                );
            })
        };
    })
}) {
    static readonly layer = Layer.effect(InstallmentPlanRepository, InstallmentPlanRepository.make).pipe(
        Layer.provide([AccountRepository.layer, AccountBalanceRepository.layer, DebtEventRepository.layer])
    );
}
