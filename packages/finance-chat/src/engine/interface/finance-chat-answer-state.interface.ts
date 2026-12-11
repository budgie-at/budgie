import type { FinanceChatSourceInterface } from './finance-chat-source.interface';
import type { ThemeUndoInterface } from '@budgie/contracts';
import type * as Ref from 'effect/Ref';

export interface FinanceChatAnswerStateInterface {
    readonly sources: Ref.Ref<readonly FinanceChatSourceInterface[]>;
    readonly calls: Ref.Ref<number>;
    readonly decodeFailures: Ref.Ref<number>;
    readonly themeUndo: Ref.Ref<ThemeUndoInterface | null>;
}
