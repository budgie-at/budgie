import { t } from '@lingui/core/macro';
import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { ArrowRight } from 'reicon-react';

import { FeaturePageCta } from '../../../feature/component/feature-page-cta/feature-page-cta';
import { FeaturePageRelated } from '../../../feature/component/feature-page-related/feature-page-related';
import { PILLAR_CLASS_NAME } from '../../../feature/constant/pillar-class-name.constant';
import { BreadcrumbsJsonLd } from '../../../generic/component/breadcrumbs-json-ld/breadcrumbs-json-ld';
import { UpdatedDate } from '../../../generic/component/updated-date/updated-date';
import { WebPageJsonLd } from '../../../generic/component/web-page-json-ld/web-page-json-ld';
import { getI18nInstance } from '../../../i18n/app-router-i18n';
import { USE_CASE_REGISTRY } from '../../constant/use-case-registry.constant';
import { UseCaseFreeSource } from '../use-case-free-source/use-case-free-source';
import { UseCaseLinkList } from '../use-case-link-list/use-case-link-list';

import type { UseCaseMetadataInterface } from '../../interface/use-case-metadata.interface';
import type { ReactNode } from 'react';

interface Props {
    readonly lang: string;
    readonly meta: UseCaseMetadataInterface;
    readonly storeActions?: ReactNode;
    readonly children: ReactNode;
}

export const UseCasePageShell = ({ lang, meta, storeActions, children }: Props) => {
    const i18n = getI18nInstance(lang);
    const path = `/use-cases/${meta.slug}`;
    const others = USE_CASE_REGISTRY.filter(useCase => useCase.slug !== meta.slug);

    return (
        <main
            className={`uc-page flex-1 [overflow-wrap:anywhere] focus:outline-none ${PILLAR_CLASS_NAME[meta.pillar]}`}
            id="main-content"
            tabIndex={-1}
        >
            <BreadcrumbsJsonLd locale={lang} path={path}>
                <BreadcrumbsJsonLd.Item name={t(i18n)`Home`} path={`/${lang}`} />
                <BreadcrumbsJsonLd.Item name={t(i18n)`Use cases`} path={`/${lang}/use-cases`} />
                <BreadcrumbsJsonLd.Item name={i18n._(meta.title)} path={`/${lang}${path}`} />
            </BreadcrumbsJsonLd>
            <WebPageJsonLd
                description={i18n._(meta.metaDescription)}
                locale={lang}
                path={path}
                publishedAt={meta.publishedAt}
                title={i18n._(meta.metaTitle)}
                updatedAt={meta.updatedAt}
            />
            {children}
            <UpdatedDate className="container uc-updated" date={meta.updatedAt} locale={lang} />
            <FeaturePageRelated locale={lang} slugs={meta.relatedFeatureSlugs} />
            <nav aria-labelledby="use-case-more-heading" className="w-full py-12 md:py-16">
                <div className="container">
                    <div className="flex flex-wrap items-end justify-between gap-4">
                        <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance" id="use-case-more-heading">
                            <Trans>Other ways people use Budgie</Trans>
                        </h2>
                        <Link
                            className="inline-flex items-center gap-1 rounded-sm text-sm font-medium underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                            href={`/${lang}/use-cases`}
                        >
                            <Trans>All use cases</Trans>
                            <ArrowRight aria-hidden="true" className="size-4" />
                        </Link>
                    </div>
                    <UseCaseLinkList locale={lang} entries={others} />
                </div>
            </nav>
            <UseCaseFreeSource locale={lang} />
            <FeaturePageCta locale={lang} storeActions={storeActions} />
        </main>
    );
};
