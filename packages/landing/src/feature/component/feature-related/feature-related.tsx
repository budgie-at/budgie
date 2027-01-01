import { Trans } from '@lingui/react/macro';

import { isDefined, isNotEmptyArray } from '@rnw-community/shared';

import { MEDIA_MANIFEST } from '../../../generic/constant/media-manifest.constant';
import { getI18nInstance } from '../../../i18n/app-router-i18n';
import { FEATURE_REGISTRY } from '../../constant/feature-registry.constant';
import { FeatureCard } from '../feature-card/feature-card';
import { FeatureRelatedCard } from '../feature-related-card/feature-related-card';

interface Props {
    readonly locale: string;
    readonly slugs: readonly string[];
}

export const FeatureRelated = ({ locale, slugs }: Props) => {
    const i18n = getI18nInstance(locale);
    const features = slugs.map(slug => FEATURE_REGISTRY.find(feature => feature.slug === slug)).filter(isDefined);
    const shotCards = features
        .flatMap(feature =>
            MEDIA_MANIFEST.filter(entry => entry.slug === feature.slug)
                .slice(0, 1)
                .map(entry => ({ feature, scene: entry.scene }))
        )
        .slice(0, 3);
    const textCards = features.filter(feature => !shotCards.some(card => card.feature.slug === feature.slug));

    return (
        <section aria-labelledby="related-heading" className="feature-section">
            <div className="container">
                <div className="feature-section-head">
                    <h2 className="feature-section-title" id="related-heading">
                        <Trans>Works well with</Trans>
                    </h2>
                </div>
                {isNotEmptyArray(shotCards) && (
                    <div className="feature-related">
                        {shotCards.map(({ feature, scene }) => (
                            <FeatureRelatedCard feature={feature} key={feature.slug} locale={locale} scene={scene} />
                        ))}
                    </div>
                )}
                {isNotEmptyArray(textCards) && (
                    <div className="mt-4 grid grid-cols-1 gap-4 min-[60rem]:mt-6 min-[60rem]:grid-cols-3 min-[60rem]:gap-6">
                        {textCards.map((feature, index) => (
                            <FeatureCard
                                index={index}
                                key={feature.slug}
                                locale={locale}
                                pillar={feature.pillar}
                                slug={feature.slug}
                                tagline={i18n._(feature.tagline)}
                                title={i18n._(feature.name)}
                            />
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
};
