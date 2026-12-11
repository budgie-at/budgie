import * as Schema from 'effect/Schema';

export class UiThemeNotFoundError extends Schema.TaggedError<UiThemeNotFoundError, { readonly brand: unique symbol }>()(
    'UiThemeNotFoundError',
    { customThemeId: Schema.Finite }
) {
    override get message(): string {
        return `UI theme ${this.customThemeId} not found`;
    }
}
