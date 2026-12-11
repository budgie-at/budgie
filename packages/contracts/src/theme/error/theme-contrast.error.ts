import * as Schema from 'effect/Schema';

import { ColorRoleEnum } from '../enum/color-role.enum';

export class ThemeContrastError extends Schema.TaggedError<ThemeContrastError, { readonly brand: unique symbol }>()('ThemeContrastError', {
    role: Schema.Enum(ColorRoleEnum),
    required: Schema.Finite,
    achieved: Schema.Finite
}) {
    override get message(): string {
        return `${this.role} cannot reach a ${this.required}:1 contrast, the best is ${this.achieved.toFixed(2)}:1`;
    }
}
