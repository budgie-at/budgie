import * as Effect from 'effect/Effect';
import Papa, { ParseStepResult } from 'papaparse';

import { isDefined, isNotEmptyArray, isNotEmptyString } from '@rnw-community/shared';

import type { CsvOverviewInterface } from '../interface/csv-overview.interface';

const MAX_SAMPLE_VALUES = 50;
const DELIMITER_CANDIDATES = [',', '\t', '|', ';', Papa.RECORD_SEP, Papa.UNIT_SEP];

const appendRowSamples = (row: Record<string, string>, headers: readonly string[], samples: Record<string, string[]>): number => {
    let completed = 0;

    for (const header of headers) {
        const columnSamples = Object.hasOwn(samples, header) ? samples[header] : null;

        if (isDefined(columnSamples) && columnSamples.length < MAX_SAMPLE_VALUES) {
            const rawValue = Object.hasOwn(row, header) ? row[header] : '';
            const trimmedValue = isNotEmptyString(rawValue) ? rawValue.trim() : '';

            if (isNotEmptyString(trimmedValue)) {
                columnSamples.push(trimmedValue);

                if (columnSamples.length === MAX_SAMPLE_VALUES) {
                    completed += 1;
                }
            }
        }
    }

    return completed;
};

export const parseCsvOverview = (csvText: string) =>
    Effect.callback<CsvOverviewInterface, Error>(resume => {
        let headers: string[] = [];
        let isInitialized = false;
        let rowCount = 0;
        let remainingColumns = 0;
        const samples: Record<string, string[]> = {};

        const initializeHeaders = (fields: readonly string[] | undefined): void => {
            if (isInitialized || !isDefined(fields) || !isNotEmptyArray(fields)) {
                return;
            }

            isInitialized = true;
            headers = [...fields];

            for (const header of headers) {
                if (!Object.hasOwn(samples, header)) {
                    samples[header] = [];
                    remainingColumns += 1;
                }
            }
        };

        Papa.parse<Record<string, string>>(csvText, {
            header: true,
            skipEmptyLines: true,
            delimitersToGuess: DELIMITER_CANDIDATES.filter(delimiter => csvText.includes(delimiter)),
            step: ({ data, meta }: ParseStepResult<Record<string, string>>) => {
                initializeHeaders(meta.fields);
                rowCount += 1;

                if (remainingColumns > 0) {
                    remainingColumns -= appendRowSamples(data, headers, samples);
                }
            },
            complete: () => {
                if (rowCount === 0) {
                    initializeHeaders(Papa.parse(csvText, { header: true, skipEmptyLines: true }).meta.fields);
                }

                resume(Effect.succeed({ headers, rowCount, samples }));
            },
            error: (error: Error) => void resume(Effect.fail(error))
        });
    });
