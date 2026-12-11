import { UserIconNameEnum } from '@budgie/contracts';
import { ExternalAccountService } from '@budgie/sync';
import { i18n } from '@lingui/core';
import { msg } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import { useRouter } from 'expo-router';

import { emptyFn } from '@rnw-community/shared';

import { ActionsMenuItem } from '../../../@generic/component/actions-menu-item/actions-menu-item';
import { ActionsMenu } from '../../../@generic/component/actions-menu/actions-menu';
import { TestIDPartEnum } from '../../../@generic/enum/test-id-part.enum';
import { useSingleFlight } from '../../../@generic/hook/use-single-flight.hook';
import { confirmAlert } from '../../../@generic/utils/confirm-alert/confirm-alert.util';
import { testID } from '../../../@generic/utils/test-id.util';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useArchiveAccount } from '../../../account/hooks/use-archive-account.hook';

import type { ReactNode } from 'react';

interface Props {
    readonly accountId: number;
    readonly rowTestID: string;
    readonly title: string;
    readonly children: ReactNode;
}

const markBankIntegrationAccountExternal = (accountId: number) =>
    Effect.gen(function* () {
        const confirmed = yield* confirmAlert({
            title: i18n._(msg`Mark as External?`),
            message: i18n._(
                msg`This account will be archived and its transfers will become income and expenses on your other accounts. This cannot be undone.`
            ),
            confirmText: i18n._(msg`Mark External`),
            cancelText: i18n._(msg`Cancel`),
            isDestructive: true
        });

        if (!confirmed) {
            return;
        }

        const externalAccountService = yield* ExternalAccountService;

        yield* externalAccountService.markExternal(accountId);
    });

export const BankIntegrationAccountMenu = ({ accountId, rowTestID, title, children }: Props) => {
    const { t } = useLingui();
    const router = useRouter();
    const { handleArchive, isLoading, isArchivable, isBrokerageCash } = useArchiveAccount(accountId, emptyFn);
    const { isLoading: isMarkingExternal, run: runMarkExternal } = useSingleFlight();

    const handleDetails = () => void router.navigate({ pathname: '/account/[id]/details', params: { id: String(accountId) } });
    const handleEdit = () => void router.navigate({ pathname: '/account/[id]/update', params: { id: String(accountId) } });
    const handleMarkExternal = () =>
        void runMarkExternal(markBankIntegrationAccountExternal(accountId).pipe(toastOnFailure(t`Could not mark account as external`)));

    const isBusy = isLoading || isMarkingExternal;
    const archiveLabel = isBrokerageCash ? t`Archive brokerage` : t`Archive`;
    const externalItem = isBrokerageCash ? null : (
        <ActionsMenuItem
            icon={UserIconNameEnum.ArrowUpRight}
            label={t`External account`}
            onPress={handleMarkExternal}
            {...testID(rowTestID, TestIDPartEnum.MENU, TestIDPartEnum.EXTERNAL)}
        />
    );
    const triggerTestID = testID(rowTestID, TestIDPartEnum.MENU).testID;

    return (
        <ActionsMenu
            trigger={children}
            accessibilityLabel={t`Options for ${title}`}
            isDisabled={isBusy}
            triggerClassName="items-center justify-center size-[44px]"
            hitSlop={0}
            triggerSize={44}
            triggerTestID={triggerTestID}
        >
            <ActionsMenuItem
                icon={UserIconNameEnum.Info}
                label={t`Details`}
                onPress={handleDetails}
                {...testID(rowTestID, TestIDPartEnum.MENU, TestIDPartEnum.DETAILS)}
            />
            <ActionsMenuItem
                icon={UserIconNameEnum.Pencil}
                label={t`Edit`}
                onPress={handleEdit}
                {...testID(rowTestID, TestIDPartEnum.MENU, TestIDPartEnum.EDIT)}
            />
            {isArchivable ? (
                <>
                    {externalItem}
                    <ActionsMenuItem
                        icon={UserIconNameEnum.Archive}
                        label={archiveLabel}
                        onPress={handleArchive}
                        variant="destructive"
                        {...testID(rowTestID, TestIDPartEnum.MENU, TestIDPartEnum.ARCHIVE)}
                    />
                </>
            ) : null}
        </ActionsMenu>
    );
};
