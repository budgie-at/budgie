import { AccountAssociationEnum, AccountDebtTypeEnum, AccountTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { useLingui } from '@lingui/react/macro';
import { useRouter } from 'expo-router';

import { isDefined } from '@rnw-community/shared';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { ActionsMenu } from '../../../@generic/component/actions-menu/actions-menu';
import { Icon } from '../../../@generic/component/icon/icon';
import { useRunWhenFocused } from '../../../@generic/hook/use-run-when-focused.hook';
import { dismissAllOrReplace } from '../../../@generic/utils/dismiss-all-or-replace.util';
import { AccountDetailsSelector } from '../../../app/(main)/account/[id]/account-details.selector';
import { BrokerageSelector } from '../../../brokerage/selector/brokerage.selector';
import { useRevertInstallmentPlan } from '../../../installment-plan/hook/use-revert-installment-plan.hook';
import { isListedSecurityType } from '../../../instrument/utils/is-listed-security-type.util';
import { useArchiveAccount } from '../../hooks/use-archive-account.hook';

import { useDepositCloseAction } from './use-deposit-close-action.hook';

import type { AccountWithInstrumentEntityInterface } from '@budgie/contracts';

interface Props {
    readonly account: Pick<
        AccountWithInstrumentEntityInterface,
        'id' | 'type' | 'debtType' | 'integrationId' | AccountAssociationEnum.INSTRUMENT
    >;
}

export const AccountActionsMenu = ({ account }: Props) => {
    const { t } = useLingui();
    const router = useRouter();
    const runWhenFocused = useRunWhenFocused();
    const closeAction = useDepositCloseAction(account.id);
    const archiveAction = useArchiveAccount(account.id, () => void runWhenFocused(() => void dismissAllOrReplace('/')));
    const revertAction = useRevertInstallmentPlan();

    const handleEdit = () => void router.navigate({ pathname: '/account/[id]/update', params: { id: String(account.id) } });
    const handleSell = () => void router.navigate({ pathname: '/securities/sell/[id]', params: { id: String(account.id) } });
    const handleRevert = () => void revertAction.revert(account.id, () => void runWhenFocused(() => void dismissAllOrReplace('/')));

    const isBusy = closeAction.isLoading || archiveAction.isLoading || revertAction.isLoading;
    const isBrokeragePosition = isDefined(account.integrationId) && isListedSecurityType(account.instrument.type);
    const archiveLabel = archiveAction.isBrokerageCash ? t`Archive brokerage` : t`Archive`;
    const isInstallmentPlan = account.type === AccountTypeEnum.DEBT && account.debtType === AccountDebtTypeEnum.INSTALLMENT;

    const typeSpecificItem =
        account.type === AccountTypeEnum.DEPOSIT ? (
            <ActionsMenuItem
                icon={UserIconNameEnum.LogOut}
                label={t`Close Deposit`}
                onPress={closeAction.handleCloseDeposit}
                variant="destructive"
                testID={AccountDetailsSelector.CloseDepositButton}
            />
        ) : (
            <ActionsMenuItem
                icon={UserIconNameEnum.Archive}
                label={archiveLabel}
                onPress={archiveAction.handleArchive}
                testID={AccountDetailsSelector.ArchiveMenuButton}
            />
        );

    return (
        <ActionsMenu
            trigger={<Icon icon={UserIconNameEnum.EllipsisVertical} className="text-primary" size={24} />}
            accessibilityLabel={t`Account actions`}
            isDisabled={isBusy}
            triggerClassName="ml-auto size-[44px] items-center justify-center"
            triggerTestID={AccountDetailsSelector.ActionsButton}
        >
            <ActionsMenuItem
                icon={UserIconNameEnum.Pencil}
                label={t`Edit account`}
                onPress={handleEdit}
                testID={AccountDetailsSelector.EditButton}
            />
            {isBrokeragePosition ? (
                <ActionsMenuItem
                    icon={UserIconNameEnum.HandCoins}
                    label={t`Sell`}
                    onPress={handleSell}
                    testID={BrokerageSelector.SellButton}
                />
            ) : null}
            {isInstallmentPlan ? (
                <ActionsMenuItem
                    icon={UserIconNameEnum.Undo2}
                    label={t`Undo pay in parts`}
                    onPress={handleRevert}
                    variant="destructive"
                    testID={AccountDetailsSelector.RevertInstallmentPlanButton}
                />
            ) : null}
            {archiveAction.isArchivable ? typeSpecificItem : null}
        </ActionsMenu>
    );
};
