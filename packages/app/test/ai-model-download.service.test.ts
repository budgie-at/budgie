import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Stream from 'effect/Stream';
import { File } from 'expo-file-system';
import { beforeEach, vi } from 'vitest';

import { appAtomRegistry } from '../src/@generic/constant/app-atom-registry.constant';
import { NetworkTypeEnum } from '../src/@generic/enum/network-type.enum';
import { NetworkService } from '../src/@generic/service/network.service';
import { AI_MODEL_FILES } from '../src/ai/constant/ai-model-files.constant';
import { aiModelDownloadSnapshotAtom } from '../src/ai/constant/ai-snapshot-atoms.constant';
import { AiModelDownloadStatusEnum } from '../src/ai/enum/ai-model-download-status.enum';
import { AiSubsystemNameEnum } from '../src/ai/enum/ai-subsystem-name.enum';
import { AiModelDownloadService } from '../src/ai/service/ai-model-download.service';

const mockState = vi.hoisted(() => ({
    aiEnabled: true,
    isCellular: false,
    fileReads: 0,
    networkCurrentCalls: 0,
    networkChangesCalls: 0,
    files: new Map<string, { contents: string; size: number }>()
}));

vi.mock('react-native', () => ({
    AppState: { currentState: 'background', addEventListener: () => ({ remove: () => undefined }) },
    Platform: { OS: 'ios' }
}));
vi.mock('expo-network', () => ({
    NetworkStateType: { NONE: 'NONE', WIFI: 'WIFI', ETHERNET: 'ETHERNET', CELLULAR: 'CELLULAR', UNKNOWN: 'UNKNOWN' },
    getNetworkStateAsync: () => Promise.resolve({ type: 'WIFI', isConnected: true }),
    addNetworkStateListener: () => ({ remove: () => undefined })
}));
vi.mock('expo-constants', () => ({
    default: {
        expoConfig: {
            extra: {
                get aiEnabled() {
                    return mockState.aiEnabled;
                }
            }
        }
    }
}));
vi.mock('expo-file-system', async () => {
    const { Directory } = await import('./fixture/expo-directory-fake');

    class MockFile {
        readonly uri: string;

        constructor(parent: string | { readonly uri: string }, name?: string) {
            const base = typeof parent === 'string' ? parent : parent.uri;
            this.uri = typeof name === 'string' ? `${base}/${name}` : base;
        }

        get exists() {
            mockState.fileReads += 1;

            return mockState.files.has(this.uri);
        }

        get size() {
            return mockState.files.get(this.uri)?.size ?? 0;
        }

        textSync() {
            return mockState.files.get(this.uri)?.contents ?? '';
        }

        writeSync(contents: string) {
            mockState.files.set(this.uri, { contents, size: contents.length });
        }

        delete() {
            mockState.files.delete(this.uri);
        }

        moveSync(target: MockFile) {
            const entry = mockState.files.get(this.uri);
            if (entry) {
                mockState.files.set(target.uri, entry);
                mockState.files.delete(this.uri);
            }
        }
    }

    return {
        Directory,
        DownloadTask: { fromSavable: vi.fn() },
        File: MockFile,
        Paths: { document: 'documents', availableDiskSpace: 10_000_000_000 }
    };
});

const networkLayer = Layer.mock(NetworkService)({
    current: Effect.sync(() => {
        mockState.networkCurrentCalls += 1;

        return mockState.isCellular ? NetworkTypeEnum.CELLULAR : NetworkTypeEnum.WIFI;
    }),
    changes: Stream.unwrap(
        Effect.sync(() => {
            mockState.networkChangesCalls += 1;

            return Stream.empty;
        })
    )
});

const downloadLayer = Layer.effect(AiModelDownloadService, AiModelDownloadService.make).pipe(Layer.provide(networkLayer));

const expectNoStartupIo = () => {
    expect([mockState.fileReads, mockState.networkCurrentCalls, mockState.networkChangesCalls]).toEqual([0, 0, 0]);
};

describe('AiModelDownloadService lazy initialization', () => {
    beforeEach(() => {
        mockState.aiEnabled = true;
        mockState.isCellular = false;
        mockState.fileReads = 0;
        mockState.networkCurrentCalls = 0;
        mockState.networkChangesCalls = 0;
        mockState.files.clear();
        appAtomRegistry.set(aiModelDownloadSnapshotAtom, {
            ...appAtomRegistry.get(aiModelDownloadSnapshotAtom),
            status: AiModelDownloadStatusEnum.NOT_STARTED
        });
    });

    it.effect('performs zero filesystem or network calls when building the layer', () =>
        Effect.gen(function* () {
            yield* AiModelDownloadService;

            expectNoStartupIo();
        }).pipe(Effect.provide(downloadLayer))
    );

    it.effect('skips initialization and returns null/void immediately when AI is disabled', () =>
        Effect.gen(function* () {
            mockState.aiEnabled = false;
            const service = yield* AiModelDownloadService;

            expect(service.modelPath(AiSubsystemNameEnum.CHAT)).toBeNull();
            yield* service.setWifiOnly(false);
            yield* service.start(new Set([AiSubsystemNameEnum.CHAT]));
            yield* service.suspend();

            expectNoStartupIo();
        }).pipe(Effect.provide(downloadLayer))
    );

    it.effect('stores wifiOnly without initializing and honors it once initialized', () =>
        Effect.gen(function* () {
            mockState.isCellular = true;
            const service = yield* AiModelDownloadService;

            yield* service.setWifiOnly(false);
            expectNoStartupIo();

            yield* service.setWifiOnly(true);
            expectNoStartupIo();

            yield* service.start(new Set([AiSubsystemNameEnum.CHAT]));
            yield* Effect.yieldNow;

            expect(mockState.networkCurrentCalls).toBe(1);
            expect(mockState.networkChangesCalls).toBe(1);
            expect(appAtomRegistry.get(aiModelDownloadSnapshotAtom).status).toBe(AiModelDownloadStatusEnum.WAITING_FOR_WIFI);
        }).pipe(Effect.provide(downloadLayer))
    );

    it.effect('initializes lazily once under concurrent public calls when AI is enabled', () =>
        Effect.gen(function* () {
            const stateUri = 'documents/ai-model-download.json';
            mockState.files.set(stateUri, { contents: '{"hold":"PAUSED","resumes":{}}', size: 32 });
            const service = yield* AiModelDownloadService;

            expectNoStartupIo();

            yield* Effect.all([service.start(new Set([AiSubsystemNameEnum.CHAT])), service.suspend()], { concurrency: 'unbounded' });
            yield* Effect.yieldNow;

            expect(mockState.networkCurrentCalls).toBe(1);
            expect(mockState.networkChangesCalls).toBe(1);
            expect(mockState.fileReads).toBeGreaterThan(0);
            expect(appAtomRegistry.get(aiModelDownloadSnapshotAtom).status).toBe(AiModelDownloadStatusEnum.PAUSED);

            const callsAfterInit = mockState.networkCurrentCalls;
            yield* service.setWifiOnly(false);
            expect(mockState.networkCurrentCalls).toBe(callsAfterInit);
        }).pipe(Effect.provide(downloadLayer))
    );

    it.effect('removes the previous chat model and never resumes its partial download as the current model', () =>
        Effect.gen(function* () {
            const retiredUri = 'documents/Qwen3-1.7B-Q4_K_M.gguf';
            const oldResume = '{"resumeData":"old","bytesWritten":900,"totalBytes":1000,"reportedTotalBytes":1000}';
            const contents = `{"hold":"PAUSED","resumes":{"${AiSubsystemNameEnum.CHAT}":${oldResume}}}`;
            mockState.files.set('documents/ai-model-download.json', { contents, size: contents.length });
            mockState.files.set(retiredUri, { contents: '', size: 1_000 });
            const service = yield* AiModelDownloadService;

            yield* service.start(new Set([AiSubsystemNameEnum.CHAT]));

            expect(mockState.files.has(retiredUri)).toBe(false);
            expect(appAtomRegistry.get(aiModelDownloadSnapshotAtom).models[AiSubsystemNameEnum.CHAT]).toEqual({
                bytesWritten: 0,
                totalBytes: AI_MODEL_FILES[AiSubsystemNameEnum.CHAT].estimatedBytes,
                isComplete: false
            });
        }).pipe(Effect.provide(downloadLayer))
    );

    it.effect('keeps a paused download of a model that has not changed', () =>
        Effect.gen(function* () {
            const totalBytes = AI_MODEL_FILES[AiSubsystemNameEnum.STT].estimatedBytes;
            const resume = `{"resumeData":"data","bytesWritten":900,"totalBytes":${totalBytes},"reportedTotalBytes":${totalBytes}}`;
            const contents = `{"hold":"PAUSED","resumes":{"${AiSubsystemNameEnum.STT}":${resume}}}`;
            mockState.files.set('documents/ai-model-download.json', { contents, size: contents.length });
            const service = yield* AiModelDownloadService;

            yield* service.start(new Set([AiSubsystemNameEnum.STT]));

            expect(appAtomRegistry.get(aiModelDownloadSnapshotAtom).models[AiSubsystemNameEnum.STT]).toEqual({
                bytesWritten: 900,
                totalBytes,
                isComplete: false
            });
        }).pipe(Effect.provide(downloadLayer))
    );

    it.effect('stays paused when a previous model cannot be removed', () =>
        Effect.gen(function* () {
            const contents = '{"hold":"PAUSED","resumes":{}}';
            mockState.files.set('documents/ai-model-download.json', { contents, size: contents.length });
            mockState.files.set('documents/Qwen3-1.7B-Q4_K_M.gguf', { contents: '', size: 1_000 });
            vi.spyOn(File.prototype, 'delete').mockImplementationOnce(() => {
                throw new Error('locked');
            });
            const service = yield* AiModelDownloadService;

            yield* service.start(new Set([AiSubsystemNameEnum.CHAT]));

            expect(appAtomRegistry.get(aiModelDownloadSnapshotAtom).status).toBe(AiModelDownloadStatusEnum.PAUSED);
        }).pipe(Effect.provide(downloadLayer))
    );
});
