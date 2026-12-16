import type { PillarEnum } from '../../feature/constant/pillar.enum';
import type { PageGenerateMetadataSourceInterface } from '../../generic/interface/page-generate-metadata-source.interface';
import type { UseCaseMotifEnum } from '../enum/use-case-motif.enum';
import type { MessageDescriptor } from '@lingui/core';

export interface UseCaseMetadataInterface extends PageGenerateMetadataSourceInterface {
    readonly pillar: PillarEnum;
    readonly motif: UseCaseMotifEnum;
    readonly title: MessageDescriptor;
    readonly tagline: MessageDescriptor;
    readonly relatedFeatureSlugs: readonly string[];
}
