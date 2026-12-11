import { matchImportColumns } from '../utils/match-import-columns.util';

import type { ImportCsvInterface } from '../interface/import-csv.interface';

const EMPTY_COLUMN_MAP = matchImportColumns([]);

export const EMPTY_IMPORT_CSV: ImportCsvInterface = {
    csvText: '',
    headers: [],
    headersSet: new Set(),
    rowCount: 0,
    samples: {},
    detectedPreset: void 0,
    matchedByName: EMPTY_COLUMN_MAP,
    matchedColumns: EMPTY_COLUMN_MAP,
    sampleMatchedColumns: {}
};
