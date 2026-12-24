import { useAtomRefresh, useAtomValue } from '@effect/atom-react/Hooks';
import * as Atom from 'effect/reactivity/Atom';
import { Paths } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';

import { isDefined, isPositiveNumber } from '@rnw-community/shared';

import { useNetworkType } from '../../@generic/hook/use-network-type.hook';
import { aiModelDownloadSummaryAtom } from '../constant/ai-model-download-summary-atom.constant';
import { AI_MODEL_DOWNLOAD_ORDER, AI_MODEL_FREE_SPACE_RESERVE_BYTES } from '../constant/ai-model-files.constant';
import { aiModelDownloadSnapshotAtom } from '../constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { sumAiModelDownloadBytes } from '../utils/sum-ai-model-download-bytes.util';

import type { AiDownloadPreflightInterface } from '../interface/ai-download-preflight.interface';

const freeDiskSpaceAtom = Atom.make(context => {
    const subscription = AppState.addEventListener('change', nextAppState => {
        if (nextAppState === 'active') {
            context.refreshSelf();
        }
    });

    context.addFinalizer(() => {
        subscription.remove();
    });

    return Paths.availableDiskSpace;
});

export const useAiDownloadPreflight = (candidateSubsystems?: ReadonlySet<AiSubsystemNameEnum>): AiDownloadPreflightInterface => {
    const networkType = useNetworkType();
    const freeDiskBytes = useAtomValue(freeDiskSpaceAtom);
    const refreshFreeDiskSpace = useAtomRefresh(freeDiskSpaceAtom);
    const summary = useAtomValue(aiModelDownloadSummaryAtom);
    const snapshot = useAtomValue(aiModelDownloadSnapshotAtom);
    useFocusEffect(refreshFreeDiskSpace);

    const candidateBytes = isDefined(candidateSubsystems)
        ? sumAiModelDownloadBytes(AI_MODEL_DOWNLOAD_ORDER.filter(name => candidateSubsystems.has(name)).map(name => snapshot.models[name]))
        : null;
    const status = isDefined(candidateBytes) ? snapshot.status : summary.status;
    const totalBytes = candidateBytes?.totalBytes ?? summary.totalBytes;
    const remainingBytes = isDefined(candidateBytes)
        ? Math.max(0, candidateBytes.totalBytes - candidateBytes.downloadedBytes)
        : summary.remainingBytes;

    const missingBytes = isPositiveNumber(freeDiskBytes)
        ? Math.max(0, remainingBytes + AI_MODEL_FREE_SPACE_RESERVE_BYTES - freeDiskBytes)
        : 0;

    return {
        status,
        totalBytes,
        remainingBytes,
        networkType,
        freeDiskBytes,
        missingBytes,
        hasEnoughSpace: !isPositiveNumber(missingBytes)
    };
};
