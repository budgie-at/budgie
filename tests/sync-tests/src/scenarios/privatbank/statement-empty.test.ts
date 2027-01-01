import { parsePrivatbankXlsx, SyncInvalidResponseError, SyncStatementEmptyError } from '@budgie/sync';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import { utils, write } from 'xlsx';

const parseFailure = (rows: readonly string[][]) => {
    const workbook = utils.book_new();

    utils.book_append_sheet(workbook, utils.aoa_to_sheet([...rows]), 'Statement');

    return Effect.flip(
        parsePrivatbankXlsx(Schema.decodeUnknownSync(Schema.Uint8Array)(write(workbook, { type: 'buffer', bookType: 'xlsx' })))
    );
};

describe('privatbank/statement-empty', () => {
    it.effect('tells a statement without payments apart from a wrong file', () =>
        Effect.gen(function* () {
            expect(yield* parseFailure([['Історія операцій'], ['Дата', 'Категорія', 'Картка']])).toBeInstanceOf(SyncStatementEmptyError);
            expect(yield* parseFailure([['Date', 'Category', 'Card'], []])).toBeInstanceOf(SyncStatementEmptyError);
            expect(yield* parseFailure([['Name', 'Total']])).toBeInstanceOf(SyncInvalidResponseError);
        })
    );
});
