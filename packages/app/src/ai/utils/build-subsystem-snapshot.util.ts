import { isDefined } from '@rnw-community/shared';

import { AiSubsystemCardStateEnum } from '../enum/ai-subsystem-card-state.enum';
import { DrainerStateEnum } from '../enum/drainer-state.enum';
import { AiSubsystemStatusSnapshotInterface } from '../interface/ai-subsystem-status-snapshot.interface';
import { DrainerSnapshotInterface } from '../interface/drainer-snapshot.interface';
import { ProgressSnapshotInterface } from '../interface/progress-snapshot.interface';

interface Labels {
    readonly boosting: string;
    readonly working: string;
    readonly ready: string;
}

export const buildSubsystemSnapshot = (
    drainer: DrainerSnapshotInterface,
    progress: ProgressSnapshotInterface,
    labels: Labels,
    blockedMessage: string | null = null
): AiSubsystemStatusSnapshotInterface => {
    if (isDefined(blockedMessage) && progress.pending > 0) {
        return { state: AiSubsystemCardStateEnum.ERROR, statusText: blockedMessage, errorMessage: blockedMessage, ...progress };
    }

    if (drainer.state === DrainerStateEnum.ERROR) {
        return {
            state: AiSubsystemCardStateEnum.ERROR,
            statusText: drainer.errorMessage ?? '',
            errorMessage: drainer.errorMessage,
            ...progress
        };
    }

    if (drainer.state === DrainerStateEnum.BOOSTING) {
        return { state: AiSubsystemCardStateEnum.BOOSTING, statusText: labels.boosting, errorMessage: null, ...progress };
    }

    if (progress.pending > 0 || progress.isRebuilding) {
        return { state: AiSubsystemCardStateEnum.WORKING, statusText: labels.working, errorMessage: null, ...progress };
    }

    return { state: AiSubsystemCardStateEnum.READY, statusText: labels.ready, errorMessage: null, ...progress };
};
