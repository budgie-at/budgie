import { ReactNode } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';

import { cn } from '../../utils/cn.util';

interface Props {
    readonly children: ReactNode;
    readonly isLoading: boolean;
    readonly className?: string;
    readonly containerClassName?: string;
    readonly loadingIndicator?: ReactNode;
}

const IS_CONTENT_COLLAPSABLE = Platform.OS !== 'android';
const DEFAULT_LOADING_INDICATOR = <ActivityIndicator size="small" style={StyleSheet.absoluteFill} />;

export const LoadingContent = ({
    children,
    isLoading,
    className,
    containerClassName,
    loadingIndicator = DEFAULT_LOADING_INDICATOR
}: Props) => {
    const contentPointerEvents = isLoading ? 'none' : 'box-none';
    const contentImportantForAccessibility = isLoading ? 'no-hide-descendants' : 'auto';
    const accessibilityState = { busy: isLoading };

    return (
        <View accessibilityState={accessibilityState} className={containerClassName}>
            <View
                collapsable={IS_CONTENT_COLLAPSABLE}
                pointerEvents={contentPointerEvents}
                accessibilityElementsHidden={isLoading}
                importantForAccessibility={contentImportantForAccessibility}
                className={cn(className, isLoading && 'opacity-0')}
            >
                {children}
            </View>
            {isLoading ? loadingIndicator : null}
        </View>
    );
};
