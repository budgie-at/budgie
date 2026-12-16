import { Trans } from '@lingui/react/macro';
import Link from 'next/link';

import { LanguageSwitcher } from '../language-switcher/language-switcher';
import { StoreButtons } from '../store-buttons/store-buttons';

interface Props {
    readonly onClose: () => void;
    readonly lang: string;
}

const mobileNavLinkClassName =
    'rounded-sm py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring';

export const MobileMenu = ({ onClose, lang }: Props) => (
    <div className="mobile-menu @6xl:hidden absolute top-full inset-x-0 flex h-[calc(100dvh-100%)] flex-col overflow-y-auto overscroll-contain bg-background border-b">
        <div className="container flex flex-1 flex-col gap-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <Link prefetch={false} className={mobileNavLinkClassName} href={`/${lang}/features`} onClick={onClose}>
                <Trans>Features</Trans>
            </Link>

            <Link prefetch={false} className={mobileNavLinkClassName} href={`/${lang}/use-cases`} onClick={onClose}>
                <Trans>Use cases</Trans>
            </Link>

            <Link prefetch={false} className={mobileNavLinkClassName} href={`/${lang}#testimonials`} onClick={onClose}>
                <Trans>Testimonials</Trans>
            </Link>

            <Link prefetch={false} className={mobileNavLinkClassName} href={`/${lang}/blog`} onClick={onClose}>
                <Trans>Blog</Trans>
            </Link>

            <Link prefetch={false} className={mobileNavLinkClassName} href={`/${lang}#faq`} onClick={onClose}>
                <Trans>FAQ</Trans>
            </Link>

            <div className="flex items-center justify-between gap-2 pt-2 border-t">
                <span className="text-sm font-medium">
                    <Trans>Language</Trans>
                </span>
                <LanguageSwitcher onSelect={onClose} />
            </div>

            <StoreButtons className="store-badges mt-6 @3xl:hidden" onClick={onClose} />
        </div>
    </div>
);
