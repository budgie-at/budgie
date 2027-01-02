export const SYNC_OPERATION_FIELDS = ['operationInstrumentId', 'operationAmount'];
export const SYNC_BANK_FIELDS = ['externalId', ...SYNC_OPERATION_FIELDS, 'toIban', 'mccCategoryId', 'providerBalance'];
