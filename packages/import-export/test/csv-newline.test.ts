import { vi } from 'bun:test';

import { detectCsvNewline } from '@budgie/contracts';
import { describe, expect, it } from '@effect/vitest';
import * as Effect from 'effect/Effect';
import Papa from 'papaparse';

import { IMPORT_PRESETS } from '../src/import/constant/import-presets.constant';
import { ImportPresetEnum } from '../src/import/enum/import-preset.enum';
import { ImporterService } from '../src/import/service/importer.service';
import { parseCsvOverview } from '../src/import/utils/csv-parser.util';

import { TestLayer } from './import-export-test-layer';

const SAMPLE_LENGTH = 1024 * 1024;
const TOKENS = ['', '"', '\r', '\n', 'a,'];
const TEXT_TOKENS = 6;

const differsFromPapa = (text: string): boolean =>
    JSON.stringify(Papa.parse(text, { newline: detectCsvNewline(text) })) !== JSON.stringify(Papa.parse(text));

describe('csv newline', () => {
    it('parses every short mix of quotes and line endings like Papa Parse does on its own', () => {
        const texts = Array.from({ length: TOKENS.length ** TEXT_TOKENS }, (_, seed) =>
            Array.from({ length: TEXT_TOKENS }, (__, index) => TOKENS[Math.floor(seed / TOKENS.length ** index) % TOKENS.length]).join('')
        );

        expect(texts.filter(differsFromPapa)).toEqual([]);
    });

    it('matches Papa Parse when a quoted field ends around the 1 MB sample limit', () => {
        const texts = [-1, 0, 1].flatMap(offset => {
            const text = `${'a,b\r\n"'.padEnd(SAMPLE_LENGTH + offset - 1, '\r')}"\r\n1,2`;

            return [text, `\uFEFF${text}`];
        });

        expect(texts.filter(differsFromPapa).length).toBe(0);
    });

    it.effect('never lets Papa Parse guess the newline, which is quadratic in Hermes', () =>
        Effect.gen(function* () {
            const importerService = yield* ImporterService;
            const parse = vi.spyOn(Papa, 'parse');
            const csvText = 'externalId,comment\r\ne-1,"Milk, bread"\r\n';

            yield* parseCsvOverview(csvText);
            yield* importerService.replaceAll(IMPORT_PRESETS[ImportPresetEnum.Budgie], csvText);

            expect(parse.mock.calls.map(([, config]) => config)).toEqual([
                expect.objectContaining({ newline: '\r\n' }),
                expect.objectContaining({ newline: '\r\n' })
            ]);
            parse.mockRestore();
        }).pipe(Effect.provide(TestLayer))
    );
});
