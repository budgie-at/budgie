import type { PageMetadataInputInterface } from './page-metadata-input.interface';
import type { MessageDescriptor } from '@lingui/core';

export interface PageGenerateMetadataSourceInterface extends Required<Pick<PageMetadataInputInterface, 'publishedAt' | 'updatedAt'>> {
    readonly slug: string;
    readonly metaTitle: MessageDescriptor;
    readonly metaDescription: MessageDescriptor;
}
