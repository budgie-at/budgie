import { AccountTypeEnum, UserIconNameEnum } from '@budgie/contracts';
import { useAtomValue } from '@effect/atom-react/Hooks';
import { useLingui } from '@lingui/react/macro';
import { router } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, {
    Easing,
    ReduceMotion,
    useAnimatedStyle,
    useReducedMotion,
    useSharedValue,
    withSpring,
    withTiming
} from 'react-native-reanimated';
import Toast from 'react-native-toast-message';
import { scheduleOnRN } from 'react-native-worklets';

import { isDefined } from '@rnw-community/shared';

import { ReceiptScannerModule } from '../../../../modules/receipt-scanner';
import { EASE_OUT, MOTION_FAST_DURATION, SPRING_SETTLE } from '../../../@generic/constant/motion.constant';
import { useCreateActionContext } from '../../../@generic/context/create-action.context';
import { isAiEnabled } from '../../../@generic/utils/is-ai-enabled.util';
import { aiSystemStatusAtom } from '../../../ai/constant/ai-system-status-atom.constant';
import { useVoiceInputContext } from '../../../ai/context/voice-input.context';
import { AiSystemStateEnum } from '../../../ai/enum/ai-system-state.enum';
import { AskBudgieMenuRow } from '../../../finance-chat/component/ask-budgie-menu-row/ask-budgie-menu-row';
import { ReceiptSourceMenu } from '../../../receipt/components/receipt-source-menu/receipt-source-menu';
import { useSetting } from '../../../settings/hook/use-setting.hook';
import { CREATE_MENU_LARGE_TEXT_FONT_SCALE } from '../../constant/create-menu-large-text-font-scale.constant';
import { CreateMenuCloseButton } from '../create-menu-close-button/create-menu-close-button';
import { CreateMenuPrimaryAction } from '../create-menu-primary-action/create-menu-primary-action';
import { CreateMenuReveal } from '../create-menu-reveal/create-menu-reveal';
import { CreateMenuTile } from '../create-menu-tile/create-menu-tile';
import { CreateMenuVoiceButton } from '../create-menu-voice-button/create-menu-voice-button';

import { CreateTransactionMenuSelector } from './create-transaction-menu.selector';

import type { RefObject } from 'react';

const OPEN_SPRING = { ...SPRING_SETTLE, duration: 320 };
const FADE_TIMING = { duration: MOTION_FAST_DURATION, easing: EASE_OUT };
const REDUCED_MOTION_FADE_TIMING = { duration: MOTION_FAST_DURATION, easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.Never };
const STACK_GAP_CLASSNAME = 'gap-lg';
const LARGE_TEXT_STACK_GAP_CLASSNAME = 'gap-md';

interface Props {
    readonly isOpen: boolean;
    readonly onClose: () => void;
    readonly triggerRef: RefObject<View | null>;
    readonly accountId?: number;
    readonly accountType?: AccountTypeEnum;
}

// eslint-disable-next-line max-lines-per-function, max-statements
export const CreateTransactionMenu = ({ isOpen, onClose, triggerRef, accountId, accountType }: Props) => {
    const { t } = useLingui();
    const createAction = useCreateActionContext();
    const { open: openVoiceInput } = useVoiceInputContext();
    const { fontScale } = useWindowDimensions();
    const firstTileRef = useRef<View>(null);
    const shouldRestoreFocusRef = useRef(false);
    const isOpenRef = useRef(isOpen);
    const [isPresented, setIsPresented] = useState(isOpen);
    const [hasOpened, setHasOpened] = useState(isOpen);

    const isVoiceInputEnabled = useSetting('isAiVoiceInputEnabled');
    const isAiAvailable = useAtomValue(aiSystemStatusAtom).state !== AiSystemStateEnum.DISABLED;
    const isReducedMotion = useReducedMotion();
    const progress = useSharedValue(0);

    if (isOpen && (!isPresented || !hasOpened)) {
        setIsPresented(true);
        setHasOpened(true);
    }

    const handleDismiss = () => {
        shouldRestoreFocusRef.current = true;
        onClose();
    };

    const handleCreateExpense = () => {
        onClose();
        router.push({ pathname: '/create-transaction/expense', params: { accountId } });
    };

    const handleCreateIncome = () => {
        onClose();
        router.push({ pathname: '/create-transaction/income', params: { accountId } });
    };

    const handleCreateTransfer = () => {
        onClose();
        const isDepositAccount = accountType === AccountTypeEnum.DEPOSIT;
        const transferParams = isDepositAccount ? { toAccountId: accountId } : { accountId };
        router.push({ pathname: '/create-transaction/transfer', params: transferParams });
    };

    const handleCreateRecurring = () => {
        onClose();
        router.push('/recurring/create');
    };

    const handleCreateAccount = () => {
        onClose();
        router.push('/create-account');
    };

    const handleAiPress = () => {
        onClose();
        openVoiceInput();
    };

    const handleCreateAction = () => {
        onClose();
        createAction?.onPress();
    };

    const showAiButton = isVoiceInputEnabled && isAiAvailable && !isDefined(createAction);
    const hasTopAction = isDefined(createAction) || isAiEnabled();
    const contextActionTestID = createAction?.testID ?? CreateTransactionMenuSelector.item(0);
    const pointerEvents = isOpen ? 'box-none' : 'none';
    const accessibilityVisibility = isOpen ? 'auto' : 'no-hide-descendants';
    const transactionRowOrder = isDefined(ReceiptScannerModule) ? 2 : 1;
    const setupRowOrder = transactionRowOrder + 1;
    const topRowOrder = transactionRowOrder + 2;
    const closeButtonClassName = isPresented ? 'opacity-100' : 'opacity-0';
    const stackGapClassName = fontScale >= CREATE_MENU_LARGE_TEXT_FONT_SCALE ? LARGE_TEXT_STACK_GAP_CLASSNAME : STACK_GAP_CLASSNAME;

    useEffect(() => {
        isOpenRef.current = isOpen;

        if (!isOpen) {
            const endPresentation = () => {
                setIsPresented(false);
            };
            const handleClosed = (finished?: boolean) => {
                'worklet';
                if (finished === true) {
                    scheduleOnRN(endPresentation);
                }
            };

            progress.set(withTiming(0, isReducedMotion ? REDUCED_MOTION_FADE_TIMING : FADE_TIMING, handleClosed));

            return;
        }

        const focusFirstTile = () => {
            if (isOpenRef.current && isDefined(firstTileRef.current)) {
                AccessibilityInfo.sendAccessibilityEvent(firstTileRef.current, 'focus');
            }
        };
        const handleOpened = (finished?: boolean) => {
            'worklet';
            if (finished === true) {
                scheduleOnRN(focusFirstTile);
            }
        };

        Toast.hide();
        progress.set(isReducedMotion ? withTiming(1, REDUCED_MOTION_FADE_TIMING, handleOpened) : withSpring(1, OPEN_SPRING, handleOpened));
    }, [isOpen, isReducedMotion, progress]);

    useEffect(() => {
        if (isOpen || !shouldRestoreFocusRef.current) {
            return;
        }

        shouldRestoreFocusRef.current = false;

        if (isDefined(triggerRef.current)) {
            AccessibilityInfo.sendAccessibilityEvent(triggerRef.current, 'focus');
        }
    }, [isOpen, triggerRef]);

    const handleHardwareBack = useEffectEvent(() => {
        handleDismiss();

        return true;
    });

    useEffect(() => {
        if (!isOpen) {
            return;
        }

        const subscription = BackHandler.addEventListener('hardwareBackPress', () => handleHardwareBack());

        return () => void subscription.remove();
    }, [isOpen]);

    const scrimStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));

    if (!hasOpened && !isPresented) {
        return null;
    }

    return (
        <View
            style={StyleSheet.absoluteFill}
            pointerEvents={pointerEvents}
            accessibilityElementsHidden={!isOpen}
            importantForAccessibility={accessibilityVisibility}
            accessibilityViewIsModal={isOpen}
            onAccessibilityEscape={handleDismiss}
        >
            <View className="absolute inset-x-0 bottom-0 gap-2xl px-lg pb-safe-or-[12px]" pointerEvents="box-none">
                <Animated.View className="absolute inset-x-0 -top-[64px] bottom-0" style={scrimStyle} pointerEvents="none">
                    <View className="h-[40px] bg-linear-to-b from-menu-wall/0 to-menu-wall" />
                    <View className="flex-1 bg-menu-wall" />
                </Animated.View>

                <View className={stackGapClassName} pointerEvents="box-none">
                    {hasTopAction ? (
                        <CreateMenuReveal progress={progress} order={topRowOrder} className="flex-row">
                            {isDefined(createAction) ? (
                                <CreateMenuTile
                                    icon={createAction.icon}
                                    label={createAction.label}
                                    testID={contextActionTestID}
                                    onPress={handleCreateAction}
                                />
                            ) : (
                                <AskBudgieMenuRow onClose={onClose} />
                            )}
                        </CreateMenuReveal>
                    ) : null}

                    <CreateMenuReveal progress={progress} order={setupRowOrder} className="flex-row gap-lg">
                        <CreateMenuTile
                            icon={UserIconNameEnum.Repeat}
                            label={t`Recurring`}
                            testID={CreateTransactionMenuSelector.Recurring}
                            onPress={handleCreateRecurring}
                        />
                        <CreateMenuTile
                            icon={UserIconNameEnum.Wallet}
                            label={t`Account`}
                            testID={CreateTransactionMenuSelector.AddAccount}
                            onPress={handleCreateAccount}
                        />
                    </CreateMenuReveal>

                    <CreateMenuReveal progress={progress} order={transactionRowOrder} className="flex-row gap-lg">
                        <CreateMenuTile
                            icon={UserIconNameEnum.ArrowRightLeft}
                            label={t`Transfer`}
                            testID={CreateTransactionMenuSelector.Transfer}
                            onPress={handleCreateTransfer}
                        />
                        <CreateMenuTile
                            icon={UserIconNameEnum.ArrowDownLeft}
                            label={t`Income`}
                            testID={CreateTransactionMenuSelector.Income}
                            onPress={handleCreateIncome}
                        />
                    </CreateMenuReveal>

                    {isDefined(ReceiptScannerModule) ? (
                        <CreateMenuReveal progress={progress} order={1} className="flex-row">
                            <ReceiptSourceMenu onClose={onClose} />
                        </CreateMenuReveal>
                    ) : null}
                </View>

                <View className="flex-row items-center gap-lg" pointerEvents="box-none">
                    <CreateMenuReveal progress={progress} order={0} className="flex-1 flex-row items-center gap-lg">
                        {showAiButton ? <CreateMenuVoiceButton onPress={handleAiPress} /> : null}
                        <CreateMenuPrimaryAction
                            ref={firstTileRef}
                            icon={UserIconNameEnum.ArrowUpRight}
                            label={t`Expense`}
                            testID={CreateTransactionMenuSelector.Expense}
                            onPress={handleCreateExpense}
                        />
                    </CreateMenuReveal>

                    <View className={closeButtonClassName}>
                        <CreateMenuCloseButton progress={progress} onPress={handleDismiss} />
                    </View>
                </View>
            </View>
        </View>
    );
};
