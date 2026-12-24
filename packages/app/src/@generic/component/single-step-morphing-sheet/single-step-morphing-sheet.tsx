import { MorphingSheetPresentationEnum } from '../../enum/morphing-sheet-presentation.enum';
import { useCloseOwnRoute } from '../../hook/use-close-own-route.hook';
import { MorphingSheet } from '../morphing-sheet/morphing-sheet';

import type { Href } from 'expo-router';
import type { ReactNode } from 'react';

const MAIN_STEP = 'MAIN';

interface Props {
    readonly onDismiss?: () => void;
    readonly fallbackRoute?: Href;
    readonly children: ReactNode;
}

export const SingleStepMorphingSheet = ({ onDismiss, fallbackRoute, children }: Props) => {
    const closeOwnRoute = useCloseOwnRoute(fallbackRoute);
    const handleDismiss = onDismiss ?? closeOwnRoute;
    const steps = { [MAIN_STEP]: { presentation: MorphingSheetPresentationEnum.CARD, content: children } };

    return <MorphingSheet steps={steps} activeStep={MAIN_STEP} onDismiss={handleDismiss} />;
};
