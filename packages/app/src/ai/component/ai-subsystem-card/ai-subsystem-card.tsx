import { UserIconNameEnum } from '@budgie/contracts';
import * as Effect from 'effect/Effect';
import { ReactNode } from 'react';
import { SharedValue } from 'react-native-reanimated';

import { AI_SUBSYSTEM_CARD_VISUALS } from '../../constant/ai-subsystem-card-visuals.constant';
import { AiRebuildResultEnum } from '../../enum/ai-rebuild-result.enum';
import { AiSubsystemStatusSnapshotInterface } from '../../interface/ai-subsystem-status-snapshot.interface';
import { AiSubsystemIcon } from '../ai-subsystem-icon/ai-subsystem-icon';
import { AiSubsystemStatusCardLayout } from '../ai-subsystem-status-card-layout/ai-subsystem-status-card-layout';

import type { AppServices } from '../../../@generic/runtime/app.runtime';
import type * as Cause from 'effect/Cause';

const ICON_SIZE = 20;
const CIRCLE_SIZE = 36;

interface Props {
    readonly snapshot: AiSubsystemStatusSnapshotInterface;
    readonly icon: UserIconNameEnum;
    readonly title: ReactNode;
    readonly rebuildAlertTitle: string;
    readonly rebuildAlertMessage: string;
    readonly rebuildLogKey: string;
    readonly onRebuild: Effect.Effect<AiRebuildResultEnum, Cause.YieldableError, AppServices>;
}

export const AiSubsystemCard = ({ snapshot, icon, title, rebuildAlertTitle, rebuildAlertMessage, rebuildLogKey, onRebuild }: Props) => {
    const visuals = AI_SUBSYSTEM_CARD_VISUALS[snapshot.state];

    const renderLeftIcon = (holdProgress: SharedValue<number>, colorClass: string) => (
        <AiSubsystemIcon
            icon={icon}
            percent={snapshot.percent}
            holdProgress={holdProgress}
            size={CIRCLE_SIZE}
            iconSize={ICON_SIZE}
            pulsePeriodMs={visuals.pulsePeriodMs}
            colorClass={colorClass}
        />
    );

    return (
        <AiSubsystemStatusCardLayout
            snapshot={snapshot}
            title={title}
            renderLeftIcon={renderLeftIcon}
            rebuildAlertTitle={rebuildAlertTitle}
            rebuildAlertMessage={rebuildAlertMessage}
            rebuildLogKey={rebuildLogKey}
            onRebuild={onRebuild}
        />
    );
};
