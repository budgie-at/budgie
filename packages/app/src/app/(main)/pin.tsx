import { router, useFocusEffect, useNavigation, usePreventRemove, useRoute } from 'expo-router';
import { CommonActions } from 'expo-router/react-navigation';
import { useEffect, useRef, useState } from 'react';
import { Keyboard } from 'react-native';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { AppToastHost } from '../../@generic/component/app-toast-host/app-toast-host';
import { ForgotPinSheet } from '../../auth/components/forgot-pin-sheet/forgot-pin-sheet';
import { PinUnlock } from '../../auth/components/pin-unlock/pin-unlock';
import { useAuthContext } from '../../auth/context/auth.context';

export default function PinScreen() {
    const navigation = useNavigation();
    const { name: pinRouteName } = useRoute();
    const { isUnlocked } = useAuthContext();
    const [isRecovering, setIsRecovering] = useState(false);
    const replayBlockedNavigationRef = useRef<(() => void) | null>(null);

    const handleForgotPin = () => void setIsRecovering(true);
    const handleTryAgain = () => void setIsRecovering(false);

    usePreventRemove(!isUnlocked, ({ repeat }) => {
        replayBlockedNavigationRef.current = repeat;
    });

    useEffect(() => void Keyboard.dismiss(), []);

    const closePinScreens = () => {
        const state = navigation.getState();
        const routes = state?.routes.filter(({ name }) => name !== pinRouteName) ?? [];

        if (isDefined(state) && isNotEmptyArray(routes)) {
            navigation.dispatch(CommonActions.reset({ ...state, index: routes.length - 1, routes }));
        } else {
            router.replace('/');
        }
    };

    useFocusEffect(() => {
        if (!isUnlocked) {
            return;
        }

        if (isDefined(replayBlockedNavigationRef.current)) {
            replayBlockedNavigationRef.current();
        } else {
            closePinScreens();
        }
    });

    const content = isRecovering ? <ForgotPinSheet onTryAgain={handleTryAgain} /> : <PinUnlock onForgotPin={handleForgotPin} />;

    return (
        <>
            {content}
            <AppToastHost />
        </>
    );
}
