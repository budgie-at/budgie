import { Trans } from '@lingui/react/macro';
import Link from 'next/link';
import { BranchUp } from 'reicon-react';

import { Button } from '../../../ui/button';
import { ProofBandLink } from '../proof-band-link/proof-band-link';

interface Props {
    readonly locale: string;
}

export const ProofBand = ({ locale }: Props) => (
    <section className="w-full border-y border-border/60 bg-muted/30 py-8 md:py-20" id="proof">
        <div className="container">
            <h2 className="max-w-2xl text-2xl md:text-4xl font-bold tracking-tight text-balance">
                <Trans>Why offline-first and source-available matter</Trans>
            </h2>

            <div className="mt-8 md:mt-12 grid gap-10 md:grid-cols-2 md:gap-16">
                <div className="flex max-w-lg flex-col items-start gap-3">
                    <h3 className="text-lg md:text-xl font-semibold tracking-tight">
                        <Trans>Your ledger stays in your hands</Trans>
                    </h3>

                    <p className="measure text-sm md:text-base leading-relaxed text-muted-foreground text-pretty">
                        <Trans>
                            You can record expenses, check budgets and review spending offline. Budgie doesn’t keep a copy of your ledger.
                            On iOS, backup and sync use your own iCloud account. You choose which accounts and budgets to share with family.
                        </Trans>
                    </p>

                    <ProofBandLink href={`/${locale}/offline-first`}>
                        <Trans>How offline-first expense tracking works</Trans>
                    </ProofBandLink>
                </div>

                <div className="flex max-w-lg flex-col items-start gap-3">
                    <h3 className="text-lg md:text-xl font-semibold tracking-tight">
                        <Trans>You do not have to take our word for it</Trans>
                    </h3>

                    <p className="measure text-sm md:text-base leading-relaxed text-muted-foreground text-pretty">
                        <Trans>
                            The source code is public under the O&apos;Saasy license. Read how the app handles your finances, see what it
                            sends over the network and open an issue if something looks off.
                        </Trans>
                    </p>

                    <Button asChild className="mt-2 rounded-full" size="lg">
                        {/* oxlint-disable-next-line lingui/no-unlocalized-strings */}
                        <Link href="https://github.com/budgie-at/budgie" rel="noopener noreferrer" target="_blank">
                            <BranchUp aria-hidden="true" className="mr-2 size-4" />
                            <Trans>Read the source on GitHub</Trans>
                        </Link>
                    </Button>

                    <ProofBandLink href={`/${locale}/open-source`}>
                        <Trans>Source-available personal finance</Trans>
                    </ProofBandLink>

                    <ProofBandLink href={`/${locale}/security`}>
                        <Trans>Encryption, PIN lock and screen protection</Trans>
                    </ProofBandLink>
                </div>
            </div>
        </div>
    </section>
);
