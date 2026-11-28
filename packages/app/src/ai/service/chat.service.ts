import { AiInvokeError, ChatInvoker } from '@budgie/ai';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';

import { isDefined } from '@rnw-community/shared';

import { NativeCallError } from '../../@generic/error/native-call.error';
import { chatModelSnapshotAtom } from '../constant/ai-snapshot-atoms.constant';
import { AiSubsystemNameEnum } from '../enum/ai-subsystem-name.enum';
import { AiNotReadyError } from '../error/ai-not-ready.error';
import { CHAT_CONTEXT_SIZE } from '../utils/ai-constants.util';
import { runCompletion } from '../utils/run-completion.util';

import { AiModelDownloadService } from './ai-model-download.service';
import { LlamaModelService } from './llama-model.service';

import type { LlamaChatContext } from '../interface/llama-chat-context.type';
import type { GenerateOptionsInterface } from '@budgie/ai';

export class ChatService extends Context.Service<ChatService>()('@budgie/app/ChatService', {
    make: Effect.gen(function* () {
        const aiModelDownloadService = yield* AiModelDownloadService;
        const model = new LlamaModelService(
            {
                name: AiSubsystemNameEnum.CHAT,
                contextSize: CHAT_CONTEXT_SIZE,
                embedding: false,
                isKvCacheQuantized: true,
                snapshot: chatModelSnapshotAtom
            },
            aiModelDownloadService
        );

        return {
            model,
            get isReady(): boolean {
                return model.isReady;
            },
            generate: (
                systemPrompt: string,
                userMessage: string,
                options?: GenerateOptionsInterface
            ): Effect.Effect<string, AiInvokeError> =>
                model.contextLock.withPermit(
                    Effect.suspend(() => {
                        const { context } = model;

                        return model.isReady && isDefined(context)
                            ? runCompletion(context, systemPrompt, userMessage, options)
                            : Effect.fail(AiInvokeError.make({ cause: AiNotReadyError.make({ subsystem: AiSubsystemNameEnum.CHAT }) }));
                    })
                ),
            useContext: <Value, Failure, Requirements>(
                use: (context: LlamaChatContext) => Effect.Effect<Value, Failure, Requirements>
            ): Effect.Effect<Value, Failure | AiNotReadyError, Requirements> =>
                model.contextLock.withPermit(
                    Effect.suspend((): Effect.Effect<Value, Failure | AiNotReadyError, Requirements> => {
                        const { context } = model;

                        return model.isReady && isDefined(context)
                            ? use(context)
                            : AiNotReadyError.make({ subsystem: AiSubsystemNameEnum.CHAT });
                    })
                ),
            interrupt: Effect.gen(function* () {
                const { context } = model;
                if (isDefined(context)) {
                    yield* Effect.tryPromise({
                        try: () => Promise.resolve(context.stopCompletion()),
                        catch: cause => NativeCallError.make({ cause })
                    });
                }
                yield* model.contextLock.withPermit(Effect.void);
            }).pipe(Effect.uninterruptible)
        };
    })
}) {
    static readonly layer = Layer.effect(ChatService, ChatService.make).pipe(Layer.provide(AiModelDownloadService.layer));

    static readonly invokerLayer = Layer.effect(ChatInvoker, ChatService).pipe(Layer.provide(ChatService.layer));
}
