import type { AlphaColorRuleInterface } from '../interface/alpha-color-rule.interface';
import type { BySchemeColorRuleInterface } from '../interface/by-scheme-color-rule.interface';
import type { MixColorRuleInterface } from '../interface/mix-color-rule.interface';
import type { OnColorRuleInterface } from '../interface/on-color-rule.interface';
import type { ReadableColorRuleInterface } from '../interface/readable-color-rule.interface';

export type ColorRuleType =
    | AlphaColorRuleInterface
    | MixColorRuleInterface
    | ReadableColorRuleInterface
    | OnColorRuleInterface
    | BySchemeColorRuleInterface;
