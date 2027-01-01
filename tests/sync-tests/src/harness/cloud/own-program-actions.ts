import { RefundConsolidationService } from '@budgie/consolidation';
import { CategorySourceEnum, PRECISION } from '@budgie/contracts';
import { AccountArchiveService, TransactionService, TransactionTransferService } from '@budgie/ledger';
import * as Effect from 'effect/Effect';

import { isDefined } from '@rnw-community/shared';

import { makeFamilyZone } from './own-devices';
import { OWN_ITEM_ACTIONS } from './own-items';
import { createOwnPayment } from './own-program-state';
import { watchOwnFamily } from './own-program-watch';
import { queryRows } from './share-harness';

import type { OwnDevice } from './own-devices';
import type { OwnAccountInterface, OwnPaymentInterface, OwnProgramInterface } from './own-program-state';

export interface OwnTurnInterface {
    readonly program: OwnProgramInterface;
    readonly device: OwnDevice;
    readonly step: number;
    readonly accounts: readonly OwnAccountInterface[];
    readonly account: OwnAccountInterface | undefined;
    readonly shown: readonly OwnPaymentInterface[];
    readonly payment: OwnPaymentInterface | undefined;
}

type OwnAction = (turn: OwnTurnInterface) => Effect.Effect<unknown, unknown>;

const ARCHIVED = `SELECT id, sync_id AS syncId FROM accounts WHERE sync_zone = 'personal' AND deleted_at IS NOT NULL ORDER BY sync_id`;

const CARDS = `SELECT id, sync_id AS syncId FROM accounts WHERE sync_zone = 'personal' AND deleted_at IS NULL AND title LIKE 'card-%' ORDER BY title DESC`;

const nothing = () => Effect.succeed('');

const onAccount =
    (action: (turn: OwnTurnInterface, account: OwnAccountInterface) => Effect.Effect<unknown, unknown>): OwnAction =>
    turn =>
        isDefined(turn.account) ? action(turn, turn.account) : nothing();

const onPayment =
    (action: (turn: OwnTurnInterface, payment: OwnPaymentInterface) => Effect.Effect<unknown, unknown>): OwnAction =>
    turn =>
        isDefined(turn.payment) ? action(turn, turn.payment) : nothing();

const run = ({ device }: OwnTurnInterface, text: string, ...parameters: readonly (string | number)[]) =>
    Effect.andThen(device.database.$client.unsafe(text, [...parameters]), device.refreshBalances);

const fetchAction = Effect.fnUntraced(function* ({ program, device }: OwnTurnInterface) {
    yield* device.fetch;
    yield* program.hasMatcher ? device.match : Effect.void;

    return '';
});

const partAction = Effect.fnUntraced(function* ({ program, device }: OwnTurnInterface) {
    const { random } = program;

    yield* random() < 0.5 ? device.fetchFamily : device.fetchOwn(random() < 0.5 ? 1000 : Math.floor(random() * 12));

    return '';
});

const publishAction = Effect.fnUntraced(function* ({ device }: OwnTurnInterface) {
    yield* device.publish();

    return '';
});

const halfAction = Effect.fnUntraced(function* ({ program, device }: OwnTurnInterface) {
    yield* device.publish(1 + Math.floor(program.random() * 4));

    return '';
});

const lateAction = Effect.fnUntraced(function* ({ program, device }: OwnTurnInterface) {
    program.isLate = true;
    yield* device.publish(program.random() < 0.5 ? 1000 : 2, true);
    program.isLate = false;

    return '';
});

const fullAction = ({ program }: OwnTurnInterface) =>
    Effect.sync(() => {
        const { family, zones, pick, random } = program;
        const zone = pick([...zones.values(), ...(isDefined(family) ? [family] : [])]);

        zone.isFull = random() < 0.5;

        return `${zone.host} ${zone.isFull}`;
    });

const shareAction = (isShared: boolean) =>
    onAccount(
        Effect.fnUntraced(function* ({ program, device }: OwnTurnInterface, account: OwnAccountInterface) {
            if (isShared) {
                program.everShared.add(account.syncId);
            }

            yield* device.share(account.syncId, isShared);

            return account.syncId;
        })
    );

const createAction = onAccount(({ program, device, step }, account) =>
    createOwnPayment(program, device, account.id, 5, step * 7200 + 500_000, program.random() < 0.3)
);

const transferAction = Effect.fnUntraced(function* ({ device, step, accounts }: OwnTurnInterface) {
    if (accounts.length > 1) {
        yield* device.seed.directTransfer({
            exchangeRate: 1,
            operatedAt: new Date(Date.UTC(2026, 9, 20, step)),
            sourceAccountId: accounts[0].id,
            sourceAmount: 7 * PRECISION,
            sourceEntryExchangeRate: 1,
            targetAccountId: accounts[1].id,
            targetAmount: 7 * PRECISION,
            toIban: null,
            title: `transfer-${step}`
        });
        yield* device.refreshBalances;
    }

    return '';
});

const matchAction = Effect.fnUntraced(function* ({ device }: OwnTurnInterface) {
    yield* device.match;

    return '';
});

const dropAccountAction = Effect.fnUntraced(function* ({ program, device, accounts, account }: OwnTurnInterface) {
    if (accounts.length > 1 && isDefined(account) && program.random() < 0.3) {
        program.dirty.add(device.person);
        program.dropped.add(account.syncId);
        yield* device.onServices(Effect.flatMap(AccountArchiveService, service => service.deleteById(account.id)));

        return account.syncId;
    }

    return '';
});

const archiveAction = Effect.fnUntraced(function* ({ program, device, accounts, account }: OwnTurnInterface) {
    const archived = (yield* queryRows<OwnAccountInterface>(device.database, ARCHIVED)).filter(
        ({ syncId }) => !program.dropped.has(syncId)
    );
    const candidates = [...archived, ...(accounts.length > 1 && isDefined(account) ? [account] : [])];
    const target = candidates.at(Math.floor(program.random() * candidates.length));

    yield* isDefined(target)
        ? device.onServices(
              Effect.flatMap(AccountArchiveService, service =>
                  archived.includes(target) ? service.restoreById(target.id) : service.archiveById(target.id)
              )
          )
        : Effect.void;

    return target?.syncId;
});

const openCard = Effect.fnUntraced(function* ({ program, device, step }: OwnTurnInterface) {
    const title = `card-${device.name}-${step}`;
    const { id, syncId } = yield* device.seed.account({ title, externalId: title });

    yield* device.run('UPDATE accounts SET title_search = lower(title)');
    yield* createOwnPayment(program, device, id, 5, step * 7200 + 5_000_000, false);

    return syncId;
});

const replaceAction = Effect.fnUntraced(function* (turn: OwnTurnInterface) {
    const { program, device, account } = turn;
    const [card] = yield* queryRows<OwnAccountInterface>(device.database, CARDS);

    if (!isDefined(card) || !isDefined(account) || card.id === account.id) {
        return yield* openCard(turn);
    }

    const count = yield* device.replaceAccount(card.syncId, account.syncId);
    const left = yield* queryRows<OwnAccountInterface>(device.database, ARCHIVED);

    for (const { id, syncId } of left.filter(each => each.id === card.id || each.id === account.id)) {
        program.dropped.add(syncId);
        program.replaced.set(syncId, id === card.id ? account.syncId : card.syncId);
    }

    return [card.syncId, account.syncId, count];
});

const undoAction = Effect.fnUntraced(function* ({ device, shown }: OwnTurnInterface) {
    const merge = shown.find(({ mergeType }) => isDefined(mergeType));

    yield* isDefined(merge) ? device.undoById(merge.id) : Effect.void;

    return merge?.syncId;
});

const findExpense = (shown: readonly OwnPaymentInterface[]) =>
    shown.find(({ type, mergeType }) => type === 'EXPENSE' && !isDefined(mergeType));

const refundAction = Effect.fnUntraced(function* ({ device, shown }: OwnTurnInterface) {
    const expense = findExpense(shown);
    const other = shown.find(each => each.id !== expense?.id && !isDefined(each.mergeType) && each.type === 'INCOME');

    if (isDefined(expense) && isDefined(other)) {
        yield* device.onServices(
            Effect.flatMap(RefundConsolidationService, service =>
                service.convertToRefund({ expenseTransactionId: expense.id, refundIncomeTransactionId: other.id })
            ).pipe(Effect.ignore)
        );

        return [expense.syncId, other.syncId];
    }

    return '';
});

const doubleAction = Effect.fnUntraced(function* ({ program, device, shown }: OwnTurnInterface) {
    const expense = findExpense(shown);
    const other = shown.find(
        each =>
            each.id !== expense?.id &&
            !isDefined(each.mergeType) &&
            each.type === 'EXPENSE' &&
            each.accountId === expense?.accountId &&
            each.amount === expense.amount
    );

    if (isDefined(expense?.externalId) && isDefined(other?.externalId)) {
        program.dirty.add(device.person);
        yield* device.absorb(expense.externalId, other.externalId, 'MANUAL_EXPENSE_DUPLICATE');

        return [expense.syncId, other.syncId];
    }

    return '';
});

const textAction = onPayment(
    Effect.fnUntraced(function* (turn: OwnTurnInterface, payment: OwnPaymentInterface) {
        const { program, device, step } = turn;

        if (program.devices.length === 5) {
            const others = (program.notes.get(payment.syncId) ?? []).filter(note => note !== payment.comment);

            program.notes.set(payment.syncId, [...others, `${device.name}-${step}`]);
        }

        const countDeletions = Effect.andThen(
            device.provide(device.own.absorb()),
            device.column<number>(`SELECT COUNT(*) AS value FROM sync_record WHERE payload LIKE '%"isRemoved":true%'`)
        );
        const [before] = yield* countDeletions;

        yield* run(turn, `UPDATE transactions SET comment = ?, updated_by = 'user' WHERE id = ?`, `${device.name}-${step}`, payment.id);

        const [after] = yield* countDeletions;

        if (after > before) {
            program.flag('a comment deleted a payment', payment.syncId);
        }

        return payment.syncId;
    })
);

const glimpseAction = Effect.fnUntraced(function* (turn: OwnTurnInterface) {
    const { program, device } = turn;
    const other = program.devices.find(({ person, name }) => person === device.person && name !== device.name);

    if (isDefined(other)) {
        yield* other.match;
        yield* other.publish();
    }

    yield* device.fetchOwn(1 + Math.floor(program.random() * 6));

    return yield* textAction(turn);
});

const receiptAction = onPayment(
    Effect.fnUntraced(function* (turn: OwnTurnInterface, { id, syncId }: OwnPaymentInterface) {
        const { program, device, step } = turn;
        const fingerprint = `receipt-${device.person}-${Math.floor(program.random() * 2)}`;

        yield* run(turn, 'DELETE FROM transaction_receipts WHERE transaction_id = ?', id);
        yield* run(turn, 'UPDATE transaction_receipts SET transaction_id = ? WHERE fingerprint = ?', id, fingerprint);
        yield* run(
            turn,
            `INSERT INTO transaction_receipts (transaction_id, fingerprint, sync_id, sync_zone) SELECT ?, ?, ?, 'personal'
            WHERE NOT EXISTS (SELECT 1 FROM transaction_receipts WHERE fingerprint = ?)`,
            id,
            fingerprint,
            `${fingerprint}-${device.name}-${step}`,
            fingerprint
        );

        return [syncId, fingerprint];
    })
);

const categoryAction = onPayment(
    Effect.fnUntraced(function* (turn: OwnTurnInterface, { id, syncId }: OwnPaymentInterface) {
        const { random } = turn.program;

        yield* run(
            turn,
            `UPDATE transaction_entries SET category_id = ?, category_source = ? WHERE transaction_id = ? AND original_transaction_id IS NULL`,
            1 + Math.floor(random() * 10),
            random() < 0.5 ? CategorySourceEnum.USER : CategorySourceEnum.AI,
            id
        );

        return syncId;
    })
);

const markDirtyMerge = ({ program, device }: OwnTurnInterface, { mergeType }: OwnPaymentInterface) => {
    program.dirty.add(isDefined(mergeType) ? device.person : '');
};

const deleteAction = onPayment(
    Effect.fnUntraced(function* (turn: OwnTurnInterface, payment: OwnPaymentInterface) {
        markDirtyMerge(turn, payment);
        yield* turn.device.onServices(Effect.flatMap(TransactionService, service => service.deleteById(payment.id)));

        if (isDefined(payment.externalId) && !isDefined(payment.mergeType)) {
            turn.program.payments.set(payment.externalId, false);
        }

        return payment.syncId;
    })
);

const amountAction = onPayment(
    Effect.fnUntraced(function* (turn: OwnTurnInterface, payment: OwnPaymentInterface) {
        markDirtyMerge(turn, payment);
        yield* run(
            turn,
            `UPDATE transaction_entries SET amount = ? WHERE transaction_id = ? AND original_transaction_id IS NULL`,
            (100 + turn.step) * PRECISION,
            payment.id
        );
        yield* run(turn, `UPDATE transactions SET updated_by = 'user' WHERE id = ?`, payment.id);

        return payment.syncId;
    })
);

const splitAction = onPayment(
    Effect.fnUntraced(function* (turn: OwnTurnInterface, { id, syncId, amount, lines, type }: OwnPaymentInterface) {
        const { program, device, step } = turn;

        if (lines !== 1 || type !== 'EXPENSE') {
            return '';
        }

        yield* device.database.$client.unsafe(
            `INSERT INTO transaction_entries (sync_id, sync_zone, type, account_id, transaction_id, amount, category_id, category_source, sequence)
            SELECT 'split-' || ? || sync_id, sync_zone, type, account_id, transaction_id, 1, ?, 'USER', 1 FROM transaction_entries
            WHERE transaction_id = ? AND original_transaction_id IS NULL`,
            [`${device.name}-${step}`, 1 + Math.floor(program.random() * 10), id]
        );
        yield* run(
            turn,
            `UPDATE transaction_entries SET amount = ? WHERE transaction_id = ? AND original_transaction_id IS NULL AND sequence = 0`,
            amount - 1,
            id
        );

        return syncId;
    })
);

const moveAction = onPayment(
    Effect.fnUntraced(function* (turn: OwnTurnInterface, { id, syncId, type, mergeType }: OwnPaymentInterface) {
        const { account } = turn;

        if (type !== 'EXPENSE' || isDefined(mergeType) || !isDefined(account)) {
            return '';
        }

        yield* run(
            turn,
            'UPDATE transaction_entries SET account_id = ? WHERE transaction_id = ? AND original_transaction_id IS NULL',
            account.id,
            id
        );
        yield* run(turn, `UPDATE transactions SET from_account_id = ?, updated_by = 'user' WHERE id = ?`, account.id, id);

        return `${syncId} to ${account.syncId}`;
    })
);

const convertAction = onPayment(
    Effect.fnUntraced(function* ({ device, account }: OwnTurnInterface, payment: OwnPaymentInterface) {
        const { id, syncId, type, mergeType, lines, accountId } = payment;

        if (lines !== 1 || type !== 'EXPENSE' || isDefined(mergeType) || !isDefined(account) || account.id === accountId) {
            return '';
        }

        yield* device.onServices(
            Effect.flatMap(TransactionTransferService, service =>
                service.convertExpenseToTransfer({ id, accountId: account.id, customExchangeRate: 0, feeEntries: [] })
            ).pipe(Effect.ignore)
        );

        return `${syncId} to ${account.syncId}`;
    })
);

const leaveAction = Effect.fnUntraced(function* ({ program, device }: OwnTurnInterface) {
    if (isDefined(device.getFamily()) && program.family?.host !== device.person) {
        yield* device.leave;

        return 'left';
    }

    return '';
});

const removeAction = ({ program, device }: OwnTurnInterface) =>
    Effect.sync(() => {
        const { family, pick } = program;

        if (family?.host !== device.person) {
            return '';
        }

        const other = pick(['a', 'b', 'c'].filter(each => each !== device.person));

        family.remove(`${other}/member`);
        family.people.delete(other);

        return other;
    });

const endAction = ({ program }: OwnTurnInterface) =>
    Effect.sync(() => {
        if (program.random() < 0.3) {
            program.family = null;
        }

        return '';
    });

const joinAction = Effect.fnUntraced(function* ({ program, device }: OwnTurnInterface) {
    if (isDefined(program.family) && program.family.people.has(device.person)) {
        return '';
    }

    if (!isDefined(program.family)) {
        program.family = makeFamilyZone(device.person);
        watchOwnFamily(program, program.family);
    }

    yield* device.join(program.family);

    return 'joined';
});

const loseAction = ({ program }: OwnTurnInterface) =>
    Effect.sync(() => {
        const { devices, notes, payments, pick, random } = program;

        if (random() >= 0.3 || devices.length !== 5) {
            return '';
        }

        const lost = pick(devices.filter(({ name }) => ['a2', 'b2'].includes(name)));

        devices.splice(devices.indexOf(lost), 1);
        notes.clear();
        payments.clear();

        return lost.name;
    });

export const OWN_ACTIONS: Readonly<Record<string, OwnAction>> = {
    ...OWN_ITEM_ACTIONS,
    fetch: fetchAction,
    part: partAction,
    publish: publishAction,
    half: halfAction,
    late: lateAction,
    full: fullAction,
    share: shareAction(true),
    unshare: shareAction(false),
    create: createAction,
    transfer: transferAction,
    match: matchAction,
    dropAccount: dropAccountAction,
    archive: archiveAction,
    replace: replaceAction,
    undo: undoAction,
    refund: refundAction,
    double: doubleAction,
    text: textAction,
    glimpse: glimpseAction,
    receipt: receiptAction,
    category: categoryAction,
    delete: deleteAction,
    amount: amountAction,
    split: splitAction,
    move: moveAction,
    convert: convertAction,
    leave: leaveAction,
    remove: removeAction,
    end: endAction,
    join: joinAction,
    lose: loseAction
};
