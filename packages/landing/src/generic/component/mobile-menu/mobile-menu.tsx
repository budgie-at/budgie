import { Trans } from '@lingui/react/macro';
import Link from 'next/link';

import { LanguageSwitcher } from '../language-switcher/language-switcher';
import { StoreButtons } from '../store-buttons/store-buttons';

interface Props {
    readonly onClose: () => void;
    readonly lang: string;
}

export const MobileMenu = ({ onClose, lang }: Props) => (
    <div className="mobile-menu lg:hidden absolute top-16 inset-x-0 flex min-h-[calc(100dvh-4rem)] flex-col bg-background border-b">
        <div className="container flex flex-1 flex-col gap-4 pt-4 pb-[max(2rem,env(safe-area-inset-bottom))]">
            <Link prefetch={false} className="py-2 text-sm font-medium" href={`/${lang}/features`} onClick={onClose}>
                <Trans>Features</Trans>
            </Link>

            <Link prefetch={false} className="py-2 text-sm font-medium" href={`/${lang}#testimonials`} onClick={onClose}>
                <Trans>Testimonials</Trans>
            </Link>

            <Link prefetch={false} className="py-2 text-sm font-medium" href={`/${lang}/blog`} onClick={onClose}>
                <Trans>Blog</Trans>
            </Link>

            <Link prefetch={false} className="py-2 text-sm font-medium" href={`/${lang}#faq`} onClick={onClose}>
                <Trans>FAQ</Trans>
            </Link>

            <div className="flex items-center justify-between gap-2 pt-2 border-t">
                <span className="text-sm font-medium">
                    <Trans>Language</Trans>
                </span>
                <LanguageSwitcher />
            </div>

            <StoreButtons className="mt-6 md:hidden" onClick={onClose} />
        </div>
    </div>
);
