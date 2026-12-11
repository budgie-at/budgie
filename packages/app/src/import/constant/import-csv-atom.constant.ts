import { parseCsvOverview } from '@budgie/import-export';
import * as Effect from 'effect/Effect';
import * as Atom from 'effect/reactivity/Atom';
import { File } from 'expo-file-system';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { detectImportPreset } from '../utils/detect-import-preset.util';
import { matchImportColumns } from '../utils/match-import-columns.util';

import { EMPTY_IMPORT_CSV } from './empty-import-csv.constant';

import type { ImportCsvInterface } from '../interface/import-csv.interface';
import type { ImportColumnMapFormValues, ImportPresetEnum } from '@budgie/import-export';

const buildSampleMatchedColumns = (
    detectedPreset: ImportPresetEnum | undefined,
    matchedByName: ImportColumnMapFormValues,
    matchedColumns: ImportColumnMapFormValues
): Partial<ImportColumnMapFormValues> =>
    isNotEmptyString(detectedPreset)
        ? {}
        : {
              ...(isNotEmptyString(matchedColumns.operatedAt) && !isNotEmptyString(matchedByName.operatedAt)
                  ? { operatedAt: matchedColumns.operatedAt }
                  : {}),
              ...(isNotEmptyString(matchedColumns.toAmount) && !isNotEmptyString(matchedByName.toAmount)
                  ? { toAmount: matchedColumns.toAmount }
                  : {}),
              ...(isNotEmptyString(matchedColumns.toCurrency) && !isNotEmptyString(matchedByName.toCurrency)
                  ? { toCurrency: matchedColumns.toCurrency }
                  : {})
          };

export const importCsvAtom = Atom.family((fileUri: string | null) =>
    Atom.make(
        isDefined(fileUri)
            ? Effect.gen(function* () {
                  const csvText = yield* Effect.promise(() => new File(fileUri).text());
                  const { headers, rowCount, samples } = yield* parseCsvOverview(csvText);
                  const detectedPreset = detectImportPreset(headers) ?? void 0;
                  const matchedByName = matchImportColumns(headers, samples, false);
                  const matchedColumns = matchImportColumns(headers, samples);

                  return {
                      csvText,
                      headers,
                      headersSet: new Set(headers),
                      rowCount,
                      samples,
                      detectedPreset,
                      matchedByName,
                      matchedColumns,
                      sampleMatchedColumns: buildSampleMatchedColumns(detectedPreset, matchedByName, matchedColumns)
                  } satisfies ImportCsvInterface;
              })
            : Effect.succeed(EMPTY_IMPORT_CSV)
    )
);
