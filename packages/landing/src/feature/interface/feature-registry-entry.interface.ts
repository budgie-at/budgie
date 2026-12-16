import type { PageGenerateMetadataSourceInterface } from '../../generic/interface/page-generate-metadata-source.interface';
import type { FeatureCategoryEnum } from '../constant/feature-category.enum';
import type { FeatureTierEnum } from '../constant/feature-tier.enum';
import type { PillarEnum } from '../constant/pillar.enum';
import type { MessageDescriptor } from '@lingui/core';

export interface FeatureRegistryEntryInterface extends PageGenerateMetadataSourceInterface {
    readonly tier: FeatureTierEnum;
    readonly pillar: PillarEnum;
    readonly category?: FeatureCategoryEnum;
    readonly name: MessageDescriptor;
    readonly tagline: MessageDescriptor;
    readonly seoKeywords: readonly string[];
    readonly relatedFeatureSlugs: readonly string[];
    readonly relatedArticleSlugs: readonly string[];
}
