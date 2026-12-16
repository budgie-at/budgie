import type { PillarEnum } from '../../feature/constant/pillar.enum';
import type { UseCaseMotifEnum } from '../enum/use-case-motif.enum';
import type { MessageDescriptor } from '@lingui/core';

export interface UseCaseMetadataInterface {
    readonly slug: string;
    readonly pillar: PillarEnum;
    readonly motif: UseCaseMotifEnum;
    readonly title: MessageDescriptor;
    readonly tagline: MessageDescriptor;
    readonly metaTitle: MessageDescriptor;
    readonly metaDescription: MessageDescriptor;
    readonly seoKeywords: readonly MessageDescriptor[];
    readonly relatedFeatureSlugs: readonly string[];
    readonly publishedAt: string;
    readonly updatedAt: string;
}
