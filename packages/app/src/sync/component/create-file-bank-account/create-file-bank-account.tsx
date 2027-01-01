import { plural } from '@lingui/core/macro';
import { useLingui } from '@lingui/react/macro';
import * as Effect from 'effect/Effect';
import * as DocumentPicker from 'expo-document-picker';
import { NotificationFeedbackType } from 'expo-haptics';
import { router } from 'expo-router';
import { ReactElement, useState } from 'react';

import { isDefined, isNotEmptyString } from '@rnw-community/shared';

import { BankLogo } from '../../../@generic/component/bank-logo/bank-logo';
import { useScreenFlight } from '../../../@generic/hook/use-screen-flight.hook';
import { useVibration } from '../../../@generic/hook/use-vibration.hook';
import { goBackOrReplace } from '../../../@generic/utils/go-back-or-replace.util';
import { toastOnFailure } from '../../../@generic/utils/toast-on-failure.util';
import { useOnboardingRedirect } from '../../../onboarding/hook/use-onboarding-redirect.hook';
import { FileImportStepEnum } from '../../enum/file-import-step.enum';
import { useAccountSelection } from '../../hook/use-account-selection.hook';
import { toastOnEmptyStatement } from '../../utils/toast-on-empty-statement.util';
import { CreateFileBankAccountFooter } from '../create-file-bank-account-footer/create-file-bank-account-footer';
import { FileImportReviewStep } from '../file-import-review-step/file-import-review-step';
import { FileUploadStep } from '../file-upload-step/file-upload-step';
import { SyncAccountsStep } from '../sync-accounts-step/sync-accounts-step';
import { SyncSetupPage } from '../sync-setup-page/sync-setup-page';

import { CreateFileBankAccountSelector } from './create-file-bank-account.selector';

import type { CreateFileBankAccountConfigInterface } from '../../interface/create-file-bank-account-config.interface';
import type { FileBankSyncImportReviewInterface, SyncAccountPreviewInterface } from '@budgie/sync';

interface CreateFileBankAccountProps {
    readonly config: CreateFileBankAccountConfigInterface;
}

const goBackHome = () => void goBackOrReplace('/');

const selectBankStatementFile = (
    mimeType: string,
    importPreview: CreateFileBankAccountConfigInterface['importPreview'],
    onPreviews: (previews: SyncAccountPreviewInterface[]) => void,
    onSelected: (asset: DocumentPicker.DocumentPickerAsset) => void
) =>
    Effect.gen(function* () {
        const result = yield* Effect.promise(() => DocumentPicker.getDocumentAsync({ type: mimeType, copyToCacheDirectory: true }));
        const asset = result.assets?.at(0);

        if (result.canceled || !isDefined(asset) || !isNotEmptyString(asset.uri)) {
            return;
        }

        yield* Effect.map(importPreview(asset.uri), onPreviews);
        onSelected(asset);
    });

const reviewSelectedBankFile = (
    selectedFile: Pick<DocumentPicker.DocumentPickerAsset, 'name' | 'uri'> | null,
    reviewImport: CreateFileBankAccountConfigInterface['reviewImport'],
    selectedAccountIds: string[],
    onReviewed: (review: FileBankSyncImportReviewInterface) => void
) =>
    Effect.gen(function* () {
        if (isDefined(selectedFile)) {
            yield* Effect.map(reviewImport(selectedFile.uri, selectedAccountIds), onReviewed);
        }
    });

const executeSelectedBankFileImport = (
    selectedFile: Pick<DocumentPicker.DocumentPickerAsset, 'name' | 'uri'> | null,
    executeImport: CreateFileBankAccountConfigInterface['executeImportForSelectedAccounts'],
    selectedAccountIds: string[],
    onImported: Effect.Effect<void>
) =>
    Effect.gen(function* () {
        if (isDefined(selectedFile)) {
            yield* executeImport(selectedFile.uri, selectedAccountIds);
            yield* onImported;
        }
    });

// eslint-disable-next-line max-statements -- Form orchestration component with multiple hooks and handlers
export const CreateFileBankAccount = ({ config }: CreateFileBankAccountProps) => {
    const { t } = useLingui();
    const [step, setStep] = useState(FileImportStepEnum.FILE);
    const [hapticNotification] = useVibration();
    const { finishWhenFocused, isLoading, run } = useScreenFlight();
    const [selectedFile, setSelectedFile] = useState<Pick<DocumentPicker.DocumentPickerAsset, 'name' | 'uri'> | null>(null);
    const [review, setReview] = useState<FileBankSyncImportReviewInterface | null>(null);
    const accountSelection = useAccountSelection();
    const { selectedAccounts, setPreviews } = accountSelection;
    const onboardingHref = useOnboardingRedirect();
    const unusableFileMessage = t`Budgie can't import this file. Export the statement from your bank again and pick the new file.`;
    const showInvalidFile = toastOnFailure(t`Invalid file`, unusableFileMessage);
    const emptyStatementMessage = t`This statement has no payments. Export it again with a longer date range.`;
    const showEmptyStatement = toastOnEmptyStatement(t`Invalid file`, emptyStatementMessage);

    const handleSelectFile = () =>
        run(
            selectBankStatementFile(config.mimeType, config.importPreview, setPreviews, asset => {
                setSelectedFile(asset);
                setStep(FileImportStepEnum.ACCOUNTS);
            }).pipe(showEmptyStatement, showInvalidFile)
        );

    const handleReview = () =>
        run(
            reviewSelectedBankFile(selectedFile, config.reviewImport, [...selectedAccounts], nextReview => {
                setReview(nextReview);
                setStep(FileImportStepEnum.REVIEW);
            }).pipe(showEmptyStatement, showInvalidFile)
        );

    const handleImport = () =>
        run(
            executeSelectedBankFileImport(
                selectedFile,
                config.executeImportForSelectedAccounts,
                [...selectedAccounts],
                Effect.sync(() => void hapticNotification(NotificationFeedbackType.Success)).pipe(
                    Effect.andThen(finishWhenFocused(() => void router.dismissTo(onboardingHref ?? '/')))
                )
            ).pipe(toastOnEmptyStatement(t`Import failed`, emptyStatementMessage), toastOnFailure(t`Import failed`, unusableFileMessage))
        );

    const newTransactionCount = isDefined(review) ? review.parsedTransactionCount - review.duplicateTransactionCount : 0;
    const importLabel = t({ message: plural(newTransactionCount, { one: 'Import # transaction', other: 'Import # transactions' }) });
    const hasSelectedAccounts = selectedAccounts.size > 0;
    const stepContent: Record<FileImportStepEnum, ReactElement | null> = {
        [FileImportStepEnum.FILE]: (
            <FileUploadStep
                steps={config.steps}
                fileIcon={config.fileIcon}
                fileTypeLabel={config.fileTypeLabel}
                selectFileText={config.selectFileText}
                onSelectFile={handleSelectFile}
                isLoading={isLoading}
            />
        ),
        [FileImportStepEnum.ACCOUNTS]: (
            <SyncAccountsStep {...accountSelection} logo={<BankLogo bankProvider={config.provider} size={36} />} />
        ),
        [FileImportStepEnum.REVIEW]: isDefined(review) ? <FileImportReviewStep review={review} fileName={selectedFile?.name ?? ''} /> : null
    };

    return (
        <SyncSetupPage
            title={config.title}
            description={config.description}
            onGoBack={goBackHome}
            footerButton={
                <CreateFileBankAccountFooter
                    step={step}
                    isLoading={isLoading}
                    hasSelectedAccounts={hasSelectedAccounts}
                    importLabel={importLabel}
                    onSelectFile={handleSelectFile}
                    onReview={handleReview}
                    onImport={handleImport}
                />
            }
            testID={CreateFileBankAccountSelector.ScrollView}
        >
            {stepContent[step]}
        </SyncSetupPage>
    );
};
