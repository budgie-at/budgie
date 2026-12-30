import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import { isViewOnlyRow } from '../../../@generic/utils/is-view-only-row.util';
import { AnimatedBackdrop } from '../../../@generic/component/animated-backdrop/animated-backdrop';
import { isListedSecurityType } from '../../../instrument/utils/is-listed-security-type.util';
import { isInzhurFundAccount } from '../../../inzhur/utils/is-inzhur-fund-account.util';
import { CreateTransactionMenu } from '../../../transaction/components/create-transaction-menu/create-transaction-menu';
import { isUntrackedOwnAccount } from '../../utils/is-untracked-own-account.util';
import { AccountFab } from '../account-fab/account-fab';

import type { AccountAssociationEnum, AccountWithInstrumentEntityInterface } from '@budgie/contracts';
import type { ReactNode } from 'react';

interface Props {
    readonly account: Pick<
        AccountWithInstrumentEntityInterface,
        'id' | 'type' | 'externalSource' | 'externalId' | 'integrationId' | 'syncZone' | AccountAssociationEnum.INSTRUMENT
    >;
    readonly children: ReactNode;
}

export const AccountDetailsMenuControls = ({ account, children }: Props) => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const [hasOpenedMenu, setHasOpenedMenu] = useState(false);
    const triggerRef = useRef<View>(null);

    const handleOpenMenu = () => {
        setHasOpenedMenu(true);
        setIsMenuOpen(true);
    };
    const handleCloseMenu = () => void setIsMenuOpen(false);
    const handleBuy = () =>
        void router.push({
            pathname: '/securities/buy/[id]',
            params: {
                id: String(account.integrationId),
                symbol: account.instrument.providerInstrumentId ?? account.instrument.symbol,
                name: account.instrument.name,
                type: account.instrument.type
            }
        });

    if (isInzhurFundAccount(account) || isUntrackedOwnAccount(account) || isViewOnlyRow(account)) {
        return children;
    }

    if (isDefined(account.integrationId) && isListedSecurityType(account.instrument.type)) {
        return (
            <>
                {children}
                <AccountFab isMenuOpen={false} onPress={handleBuy} />
            </>
        );
    }

    const contentAccessibility = isMenuOpen ? 'no-hide-descendants' : 'auto';

    return (
        <>
            <View className="flex-1" collapsable={false} importantForAccessibility={contentAccessibility}>
                {children}
            </View>
            <AccountFab ref={triggerRef} isMenuOpen={isMenuOpen} onPress={handleOpenMenu} />
            <AnimatedBackdrop isVisible={isMenuOpen} onClose={handleCloseMenu} />
            {hasOpenedMenu ? (
                <CreateTransactionMenu
                    isOpen={isMenuOpen}
                    onClose={handleCloseMenu}
                    triggerRef={triggerRef}
                    accountId={account.id}
                    accountType={account.type}
                />
            ) : null}
        </>
    );
};
