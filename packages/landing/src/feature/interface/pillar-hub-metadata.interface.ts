import type { PillarEnum } from '../constant/pillar.enum';
import type { MessageDescriptor } from '@lingui/core';

export interface PillarHubMetadataInterface {
    readonly slug: string;
    readonly pillar: PillarEnum;
    readonly title: MessageDescriptor;
    readonly metaTitle: MessageDescriptor;
    readonly metaDescription: MessageDescriptor;
    readonly seoKeywords: readonly MessageDescriptor[];
    readonly relatedArticleSlugs: readonly string[];
    readonly publishedAt: string;
    readonly updatedAt: string;
}
