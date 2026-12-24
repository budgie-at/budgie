import type { PageGenerateMetadataSourceInterface } from '../../generic/interface/page-generate-metadata-source.interface';
import type { PillarEnum } from '../constant/pillar.enum';
import type { MessageDescriptor } from '@lingui/core';

export interface PillarHubMetadataInterface extends PageGenerateMetadataSourceInterface {
    readonly pillar: PillarEnum;
    readonly title: MessageDescriptor;
    readonly relatedArticleSlugs: readonly string[];
}
