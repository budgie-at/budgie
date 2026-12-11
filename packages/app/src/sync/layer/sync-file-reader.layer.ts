import { SyncFileReader } from '@budgie/sync';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import { requireNativeModule } from 'expo';
import { File } from 'expo-file-system';

import { isDefined } from '@rnw-community/shared';

import type { PdfExtractorNativeModuleInterface } from '../interface/pdf-extractor-native-module.interface';

let pdfExtractorNativeModule: PdfExtractorNativeModuleInterface | null = null;

const getPdfExtractorNativeModule = (): PdfExtractorNativeModuleInterface => {
    if (!isDefined(pdfExtractorNativeModule)) {
        // oxlint-disable-next-line lingui/no-unlocalized-strings -- Native module identifier registered by expo-pdf-text-extract
        pdfExtractorNativeModule = requireNativeModule<PdfExtractorNativeModuleInterface>('PdfExtractor');
    }

    return pdfExtractorNativeModule;
};

export const syncFileReaderLayer = Layer.succeed(SyncFileReader, {
    readPdfTextItems: uri => Effect.promise(() => getPdfExtractorNativeModule().extractTextItems(uri)),
    readBytes: uri => Effect.promise(() => new File(uri).arrayBuffer().then(buffer => new Uint8Array(buffer))),
    readText: uri => Effect.promise(() => new File(uri).text())
});
