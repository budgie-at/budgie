import type { AiFeatureSettingsInterface } from '../interface/ai-feature-settings.interface';

export type AiFeatureToggleKey = Exclude<keyof AiFeatureSettingsInterface, 'financeChatModel'>;
