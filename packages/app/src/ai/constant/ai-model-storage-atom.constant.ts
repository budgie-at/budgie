import { SettingsEntityTable } from '@budgie/contracts';
import { getTableName } from 'drizzle-orm';
import * as Atom from 'effect/reactivity/Atom';

import { appAtomRuntime } from '../../@generic/runtime/app.runtime';
import { createLazyServiceLoader } from '../../@generic/utils/create-lazy-service-loader.util';

import { chatModelSnapshotAtom, embeddingModelSnapshotAtom, sttSnapshotAtom } from './ai-snapshot-atoms.constant';

const withAiModelStorageService = createLazyServiceLoader(
    () => import('../service/ai-model-storage.service'),
    ({ AiModelStorageService }) => ({ service: AiModelStorageService, layer: AiModelStorageService.layer })
);

const modelStatuses = [chatModelSnapshotAtom, embeddingModelSnapshotAtom, sttSnapshotAtom].map(snapshot =>
    Atom.map(snapshot, value => value.status)
);

export const aiModelStorageAtom = appAtomRuntime.factory.withReactivity([getTableName(SettingsEntityTable)])(
    appAtomRuntime.atom(get => {
        modelStatuses.forEach(status => get(status));

        return withAiModelStorageService(aiModelStorageService => aiModelStorageService.getUsage());
    })
);
