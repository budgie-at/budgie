import { useFocusEffect, useNavigation } from 'expo-router';
import { useRef } from 'react';

import type { EmptyFn } from '@rnw-community/shared';

export const useRunWhenFocused = () => {
    const navigation = useNavigation();
    const deferredActionRef = useRef<EmptyFn | null>(null);

    useFocusEffect(() => {
        const deferredAction = deferredActionRef.current;

        deferredActionRef.current = null;
        deferredAction?.();
    });

    return (action: EmptyFn) => {
        if (navigation.isFocused()) {
            action();

            return true;
        }

        deferredActionRef.current = action;

        return false;
    };
};
