import { View } from 'react-native';

import { isDefined } from '@rnw-community/shared';

import type { ReactNode } from 'react';

interface Props {
    readonly resetButton: ReactNode;
    readonly children: ReactNode;
}

export const ThemeEditorResettableRow = ({ resetButton, children }: Props) => {
    const resetSlot = isDefined(resetButton) ? (
        <View className="justify-center pr-3xl">
            <View className="absolute right-0 bottom-0 left-0 h-hairline bg-surface-separator" pointerEvents="none" />
            {resetButton}
        </View>
    ) : null;

    return (
        <View className="flex-row items-stretch">
            <View className="min-w-0 flex-1">{children}</View>
            {resetSlot}
        </View>
    );
};
