import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Atom from 'effect/reactivity/Atom';

import { AiSubsystemNameEnum } from '../../src/ai/enum/ai-subsystem-name.enum';
import { AiSubsystemStatusEnum } from '../../src/ai/enum/ai-subsystem-status.enum';
import { AiModelDownloadService } from '../../src/ai/service/ai-model-download.service';
import { ChatService } from '../../src/ai/service/chat.service';
import { LlamaModelService } from '../../src/ai/service/llama-model.service';

import type { LlamaSubsystemSnapshotInterface } from '../../src/ai/interface/llama-subsystem-snapshot.interface';
import type * as Context from 'effect/Context';

export const mockChatServiceLayer = (
    downloadLayer: Layer.Layer<AiModelDownloadService>,
    overrides: Omit<Partial<Context.Service.Shape<typeof ChatService>>, 'model' | 'isReady'>,
    isReady: boolean
) =>
    Layer.unwrap(
        Effect.map(AiModelDownloadService, download =>
            Layer.mock(ChatService)({
                ...overrides,
                isReady,
                model: new LlamaModelService(
                    {
                        name: AiSubsystemNameEnum.CHAT,
                        contextSize: 1,
                        embedding: false,
                        snapshot: Atom.make<LlamaSubsystemSnapshotInterface>({ status: AiSubsystemStatusEnum.IDLE, errorMessage: null })
                    },
                    download
                )
            })
        )
    ).pipe(Layer.provide(downloadLayer));
