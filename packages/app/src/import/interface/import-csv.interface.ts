import type { ImportColumnMapFormValues, ImportPresetEnum } from '@budgie/import-export';

export interface ImportCsvInterface {
    readonly csvText: string;
    readonly headers: string[];
    readonly headersSet: ReadonlySet<string>;
    readonly samples: Record<string, readonly string[]>;
    readonly rowCount: number;
    readonly detectedPreset: ImportPresetEnum | undefined;
    readonly matchedByName: ImportColumnMapFormValues;
    readonly matchedColumns: ImportColumnMapFormValues;
    readonly sampleMatchedColumns: Partial<ImportColumnMapFormValues>;
}
