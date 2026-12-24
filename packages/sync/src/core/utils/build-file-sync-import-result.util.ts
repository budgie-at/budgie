import type { FileBankSyncAccountImportResultInterface } from '../interface/file-bank-sync-account-import-result.interface';
import type { FileBankSyncImportResultInterface } from '../interface/file-bank-sync-import-result.interface';

export const buildFileSyncImportResult = (
    accountCount: number,
    accountImportResults: FileBankSyncAccountImportResultInterface[]
): FileBankSyncImportResultInterface => {
    const parsedTransactionCount = accountImportResults.reduce((total, result) => total + result.parsedTransactionCount, 0);
    const newTransactionCount = accountImportResults.reduce((total, result) => total + result.newTransactions.length, 0);

    return {
        accountCount,
        existingTransactionCount: parsedTransactionCount - newTransactionCount,
        newTransactionCount,
        parsedTransactionCount,
        skippedTransactionCount: 0
    };
};
