import { Trans } from '@lingui/react/macro';

import { FaqSectionAccordion } from '../faq-section-accordion/faq-section-accordion';
import { FaqSectionItem } from '../faq-section-item/faq-section-item';

export const FaqSection = () => (
    <section className="w-full py-8 md:py-20" id="faq">
        <div className="container section-split">
            <div className="section-split-head">
                <h2 className="text-2xl md:text-4xl font-bold tracking-tight text-balance">
                    <Trans>Offline expense tracker FAQ</Trans>
                </h2>

                <p className="mt-3 text-base md:text-lg text-muted-foreground text-pretty">
                    <Trans>Where the data lives, what works offline, how bank sync avoids your login, and what it costs.</Trans>
                </p>
            </div>

            <div>
                <FaqSectionAccordion>
                    <FaqSectionItem
                        answer={
                            <Trans>
                                On your phone, and in your own iCloud when backup or sync is on. Budgie has no account system and no server
                                of its own, so there is nothing for us to read. Set a PIN and the database is encrypted on the device with
                                that PIN; iCloud copies are encrypted there too, and end-to-end with Advanced Data Protection.
                            </Trans>
                        }
                        question={<Trans>Where is my financial data stored?</Trans>}
                    />

                    <FaqSectionItem
                        answer={
                            <Trans>
                                Yes. Adding transactions, budgets, tags, analytics and every screen that reads your history run entirely
                                from the local database, so the app behaves the same in aeroplane mode. Only bank sync and exchange-rate
                                refreshes need a connection, and they catch up when you are back online.
                            </Trans>
                        }
                        question={<Trans>Does Budgie work without an internet connection?</Trans>}
                    />

                    <FaqSectionItem
                        answer={
                            <Trans>
                                Yes. Monobank and Binance sync use personal read-only keys you generate yourself, and EU banks such as N26
                                and Trade Republic connect through your own Enable Banking app — transactions go straight to your phone,
                                never through a Budgie server. For other banks you can import PDF, Excel, or CSV statements instead. Budgie
                                never asks for your banking password.
                            </Trans>
                        }
                        question={<Trans>Can I sync my bank without giving Budgie my bank login?</Trans>}
                    />

                    <FaqSectionItem
                        answer={
                            <Trans>
                                Budgie is source-available under the O&apos;SAASY licence rather than an OSI-approved licence. You can read
                                every line on GitHub, audit the privacy claims, fork it, and contribute, while commercial redistribution
                                stays with the project.
                            </Trans>
                        }
                        question={<Trans>Can I inspect Budgie&apos;s source code?</Trans>}
                    />

                    <FaqSectionItem
                        answer={
                            <Trans>
                                No. Budgie is completely free, with no paywall and no paid tier. The expense tracker, bank sync, and
                                on-device AI never expire and never charge you.
                            </Trans>
                        }
                        question={<Trans>Is there a subscription?</Trans>}
                    />
                </FaqSectionAccordion>
            </div>
        </div>
    </section>
);
