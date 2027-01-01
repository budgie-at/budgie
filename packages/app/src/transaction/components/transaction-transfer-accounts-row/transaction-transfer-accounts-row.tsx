import { useLingui } from '@lingui/react/macro';
import { ReactNode, RefObject, useImperativeHandle, useState } from 'react';
import { useFormState } from 'react-hook-form';
import { LayoutChangeEvent, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { isDefined } from '@rnw-community/shared';

import { AnchoredMorphTrigger } from '../../../@generic/component/anchored-morph-trigger/anchored-morph-trigger';
import { GroupedListSection } from '../../../@generic/component/grouped-list-section/grouped-list-section';
import { RoundedEdgeEnum } from '../../../@generic/enum/rounded-edge.enum';
import { useShakeAnimation } from '../../../@generic/hook/use-shake-animation.hook';
import { TransactionFormRowPlaceholderToneEnum } from '../../enum/transaction-form-row-placeholder-tone.enum';
import { useStoredTransferSides } from '../../hook/use-stored-transfer-sides.hook';
import { useTransferAccountSelection } from '../../hook/use-transfer-account-selection.hook';
import { TransactionFormRowPlaceholder } from '../transaction-form-row-placeholder/transaction-form-row-placeholder';
import { TransferAccountPicker } from '../transfer-account-picker/transfer-account-picker';
import { TransferQuickFormSelector } from '../transfer-quick-form/transfer-quick-form.selector';
import { TransferSwapButton } from '../transfer-swap-button/transfer-swap-button';

export interface TransactionTransferAccountsRowRef {
    shakeFrom: () => void;
    shakeTo: () => void;
}

interface Props {
    readonly ref?: RefObject<TransactionTransferAccountsRowRef | null>;
    readonly children?: ReactNode;
}

// eslint-disable-next-line max-statements -- Form orchestration component with multiple hooks and handlers
export const TransactionTransferAccountsRow = ({ ref, children }: Props) => {
    const { t } = useLingui();
    const [fromRowHeight, setFromRowHeight] = useState(0);
    const { errors } = useFormState();
    const { isOneSided } = useStoredTransferSides();
    const { shake: shakeFrom, animatedStyle: fromAnimatedStyle } = useShakeAnimation();
    const { shake: shakeTo, animatedStyle: toAnimatedStyle } = useShakeAnimation();
    const { fromAccount, toAccount, handleFromPress, handleToPress, handleSwap, canSwap, isSwapShown } = useTransferAccountSelection();

    useImperativeHandle(ref, () => ({ shakeFrom, shakeTo }));

    const fromAccountSelectedTestID = isDefined(fromAccount) ? TransferQuickFormSelector.SelectedFromAccount(fromAccount.title) : void 0;
    const toAccountSelectedTestID = isDefined(toAccount) ? TransferQuickFormSelector.SelectedToAccount(toAccount.title) : void 0;

    const handleFromLayout = (event: LayoutChangeEvent) => void setFromRowHeight(event.nativeEvent.layout.height);
    const emptyPlaceholder = isOneSided ? t`Private account` : t`Choose`;
    const missingPlaceholder = (
        <TransactionFormRowPlaceholder tone={TransactionFormRowPlaceholderToneEnum.DESTRUCTIVE}>{t`Choose`}</TransactionFormRowPlaceholder>
    );
    const fromPlaceholder = isDefined(errors.root?.['fromAccountId']) ? missingPlaceholder : emptyPlaceholder;
    const toEdge = isDefined(children) ? RoundedEdgeEnum.NONE : RoundedEdgeEnum.BOTTOM;
    const toPlaceholder = isDefined(errors.root?.['toAccountId']) ? missingPlaceholder : emptyPlaceholder;

    return (
        <View>
            <GroupedListSection>
                <Animated.View style={fromAnimatedStyle} onLayout={handleFromLayout}>
                    <AnchoredMorphTrigger edge={RoundedEdgeEnum.TOP} onPress={handleFromPress}>
                        {handlePress => (
                            <TransferAccountPicker
                                label={t({ message: 'From', context: 'transfer account' })}
                                account={fromAccount}
                                placeholder={fromPlaceholder}
                                testID={TransferQuickFormSelector.FromAccount}
                                selectedTestID={fromAccountSelectedTestID}
                                onPress={handlePress}
                            />
                        )}
                    </AnchoredMorphTrigger>
                </Animated.View>
                <Animated.View style={toAnimatedStyle}>
                    <AnchoredMorphTrigger edge={toEdge} onPress={handleToPress}>
                        {handlePress => (
                            <TransferAccountPicker
                                label={t({ message: 'To', context: 'transfer account' })}
                                account={toAccount}
                                placeholder={toPlaceholder}
                                testID={TransferQuickFormSelector.ToAccount}
                                selectedTestID={toAccountSelectedTestID}
                                onPress={handlePress}
                            />
                        )}
                    </AnchoredMorphTrigger>
                </Animated.View>
                {children}
            </GroupedListSection>
            {isSwapShown ? <TransferSwapButton dividerOffset={fromRowHeight} isEnabled={canSwap} onPress={handleSwap} /> : null}
        </View>
    );
};
