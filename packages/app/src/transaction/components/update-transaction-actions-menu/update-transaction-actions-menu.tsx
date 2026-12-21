import { TransactionConsolidationTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';

import { isDefined } from '@rnw-community/shared';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { ActionsMenu } from '../../../@generic/component/actions-menu/actions-menu';
import { Icon } from '../../../@generic/component/icon/icon';
import { CreateRuleMenuItem } from '../create-rule-menu-item/create-rule-menu-item';
import { TransactionActionsMenuSelector } from '../transaction-actions-menu/transaction-actions-menu.selector';

import type { TransactionActionsMenuItemInterface } from '../../interface/transaction-actions-menu-item.interface';
import type { TransactionWithRelationsEntityInterface } from '@budgie/contracts';
import type { EmptyFn } from '@rnw-community/shared';

interface Props {
    readonly transaction: TransactionWithRelationsEntityInterface;
    readonly items: readonly TransactionActionsMenuItemInterface[];
    readonly onDelete: () => unknown;
    readonly onRevert?: EmptyFn;
}

export const UpdateTransactionActionsMenu = ({ transaction, items, onDelete, onRevert }: Props) => {
    const { t } = useLingui();
    const revertLabel =
        transaction.consolidationType === TransactionConsolidationTypeEnum.REFUND ? t`Undo Refund` : t`Separate Transactions`;

    return (
        <ActionsMenu
            trigger={<Icon icon={UserIconNameEnum.Ellipsis} size={24} className="text-primary" />}
            accessibilityLabel={t`More actions`}
            triggerClassName="min-h-[44px] min-w-[44px] items-center justify-center active:opacity-70"
            triggerTestID={TransactionActionsMenuSelector.TriggerButton}
            hitSlop={16}
            triggerSize={44}
        >
            <CreateRuleMenuItem transaction={transaction} />
            {items.map(item => (
                <ActionsMenuItem key={item.key} icon={item.icon} label={item.label} onPress={item.onPress} testID={item.testID} />
            ))}
            {isDefined(onRevert) ? (
                <ActionsMenuItem
                    icon={UserIconNameEnum.Undo2}
                    label={revertLabel}
                    onPress={onRevert}
                    variant="destructive"
                    testID={TransactionActionsMenuSelector.RevertButton}
                />
            ) : (
                <ActionsMenuItem
                    icon={UserIconNameEnum.Trash2}
                    label={t`Delete Transaction`}
                    onPress={onDelete}
                    variant="destructive"
                    testID={TransactionActionsMenuSelector.DeleteButton}
                />
            )}
        </ActionsMenu>
    );
};
