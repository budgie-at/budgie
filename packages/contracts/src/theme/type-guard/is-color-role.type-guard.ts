import { ColorRoleEnum } from '../enum/color-role.enum';

export const isColorRole = (value: string): value is ColorRoleEnum => Object.values<string>(ColorRoleEnum).includes(value);
