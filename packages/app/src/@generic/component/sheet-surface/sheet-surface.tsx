import { use } from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';

import { isDefined } from '@rnw-community/shared';

import { SheetContentInsetContext } from '../../context/sheet-content-inset.context';
import { SheetEdgeOffsetContext } from '../../context/sheet-edge-offset.context';
import { GroupedSurfacePaletteEnum } from '../../enum/grouped-surface-palette.enum';
import { useSheetBottomInset } from '../../hook/use-sheet-bottom-inset.hook';
import { cn } from '../../utils/cn.util';
import { GroupedSurface } from '../grouped-surface/grouped-surface';
import { SheetBottomFade } from '../sheet-bottom-fade/sheet-bottom-fade';

import type { ReactNode } from 'react';

const FADE_ABOVE_FOOTER = 28;
const FADE_AT_SHEET_END = 40;

interface Props {
    readonly children: ReactNode;
    readonly className?: string;
    readonly contentClassName?: string;
    readonly header?: ReactNode;
    readonly footer?: ReactNode;
}

export const SheetSurface = ({ children, header, footer, className, contentClassName }: Props) => {
    const bottomInset = useSheetBottomInset();
    const hasFooter = isDefined(footer);
    const contentInset = hasFooter ? FADE_ABOVE_FOOTER : FADE_AT_SHEET_END;
    const edgeOffset = use(SheetEdgeOffsetContext);
    const edgeStyle = useAnimatedStyle(() => ({ transform: [{ translateY: edgeOffset?.get() ?? 0 }] }));
    const footerStyles = [{ paddingBottom: bottomInset }, edgeStyle];

    return (
        <GroupedSurface palette={GroupedSurfacePaletteEnum.SHEET} className={cn('pt-lg', className)}>
            <SheetContentInsetContext value={contentInset}>
                {isDefined(header) ? <View className="px-3xl pb-md">{header}</View> : null}
                <View className={cn('flex-1 min-h-0', contentClassName)}>
                    {children}
                    <Animated.View className="absolute inset-0 z-20" style={edgeStyle} pointerEvents="none">
                        <SheetBottomFade {...(!hasFooter && { className: 'from-40%' })} />
                    </Animated.View>
                </View>
            </SheetContentInsetContext>
            {hasFooter ? (
                <Animated.View className="z-30 shrink-0 gap-y-md bg-surface px-3xl pt-xl" style={footerStyles}>
                    {footer}
                </Animated.View>
            ) : null}
        </GroupedSurface>
    );
};
