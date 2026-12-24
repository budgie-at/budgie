import { useLingui } from '@lingui/react/macro';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import ReanimatedSwipeable, { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Reanimated, { Extrapolation, SharedValue, interpolate, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';

import { isDefined } from '@rnw-community/shared';

import { DeletableRowAction } from './deletable-row-action';

import type { DeletableRowVariant } from '../../type/deletable-row-variant.type';

interface Props {
    readonly onDelete: (id: number) => void;
    readonly children: ReactNode;
    readonly id: number;
    readonly confirmation?: DeleteConfirmation;
    readonly label?: string;
    readonly isDisabled?: boolean;
    readonly variant?: DeletableRowVariant;
}

export interface DeleteConfirmation {
    readonly title?: string;
    readonly description?: string;
    readonly buttonText?: string;
}

const ACTION_WIDTH = 70;
const DRAGGED_CONTENT_OPACITY = 0.4;

export const DeletableRow = ({ children, onDelete, id, confirmation, label, isDisabled = false, variant = 'pill' }: Props) => {
    const ref = useRef<SwipeableMethods>(null);
    const previousIdRef = useRef(id);
    const { t } = useLingui();

    const [openId, setOpenId] = useState<number | null>(null);
    const isOpen = openId === id;
    const translation = useSharedValue(0);
    const contentStyle = useAnimatedStyle(() => ({
        opacity:
            variant === 'fill' ? interpolate(translation.get(), [-ACTION_WIDTH, 0], [DRAGGED_CONTENT_OPACITY, 1], Extrapolation.CLAMP) : 1
    }));
    const actionLabel = label ?? t`Delete`;

    useEffect(() => {
        const previousId = previousIdRef.current;

        if (previousId !== id) {
            previousIdRef.current = id;
            ref.current?.reset();
            translation.set(0);
            setOpenId(currentOpenId => (currentOpenId === previousId ? null : currentOpenId));
        }
    }, [id, translation]);

    const handleOpen = () => void setOpenId(id);
    const handleClose = () => void setOpenId(null);

    const handleDelete = () => void onDelete(id);

    const confirm = () => {
        if (!isDefined(confirmation)) {
            ref.current?.close();
            handleDelete();

            return;
        }

        Alert.alert(confirmation.title ?? t`Are you sure?`, confirmation.description ?? t`This action cannot be undone.`, [
            { text: confirmation.buttonText ?? t`Delete`, onPress: handleDelete, style: 'destructive' },
            { text: t`Cancel`, style: 'cancel', onPress: () => ref.current?.close() }
        ]);
    };

    const renderRightActions = (_: SharedValue<number>, drag: SharedValue<number>) => (
        <DeletableRowAction drag={drag} translation={translation} isOpen={isOpen} label={actionLabel} variant={variant} onPress={confirm} />
    );

    return (
        <ReanimatedSwipeable
            ref={ref}
            enabled={!isDisabled}
            friction={2}
            enableTrackpadTwoFingerGesture
            rightThreshold={40}
            renderRightActions={renderRightActions}
            onSwipeableOpen={handleOpen}
            onSwipeableClose={handleClose}
        >
            <Reanimated.View style={contentStyle}>{children}</Reanimated.View>
        </ReanimatedSwipeable>
    );
};
