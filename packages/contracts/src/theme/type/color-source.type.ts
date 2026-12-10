import type { ColorRoleEnum } from '../enum/color-role.enum';
import type { RgbaColorInterface } from '../interface/rgba-color.interface';
import type { ColorRuleType } from './color-rule.type';

export type ColorSourceType = ColorRoleEnum | RgbaColorInterface | ColorRuleType;
