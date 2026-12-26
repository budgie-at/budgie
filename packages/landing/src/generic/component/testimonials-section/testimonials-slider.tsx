import { Trans } from '@lingui/react/macro';

import { TestimonialCard } from './testimonial-card';

export const TestimonialsSlider = () => (
    <div className="card-row gap-8 md:grid-cols-3 lg:gap-14">
        <TestimonialCard
            author={<Trans>Software engineer</Trans>}
            quote={
                <Trans>
                    I was spending way more on &quot;small purchases&quot; without realizing it. Budgie showed me the truth in the first
                    week. The breakdown by category was eye-opening.
                </Trans>
            }
            role={<Trans>Beta tester</Trans>}
        />

        <TestimonialCard
            author={<Trans>Product manager</Trans>}
            quote={
                <Trans>
                    I found recurring subscriptions I had completely forgotten about. Canceled them straight away, and those small amounts
                    really add up.
                </Trans>
            }
            role={<Trans>Beta tester</Trans>}
        />

        <TestimonialCard
            author={<Trans>Security researcher</Trans>}
            quote={
                <Trans>
                    The privacy aspect sold me. My financial data stays on my phone. No company is mining my spending habits. That&apos;s
                    how it should be.
                </Trans>
            }
            role={<Trans>Beta tester</Trans>}
        />
    </div>
);
