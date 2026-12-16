import type { ReactNode } from 'react';

interface Props {
    readonly question: ReactNode;
    readonly answer: ReactNode;
}

export const FeaturePageFaqItem = ({ question, answer }: Props) => (
    <details className="group rounded-lg border border-border/60 bg-card p-[12px] sm:p-4 md:p-5">
        <summary className="cursor-pointer list-none font-semibold flex items-center justify-between gap-[8px] sm:gap-3 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
            <span className="min-w-0 hyphens-auto [overflow-wrap:anywhere]">{question}</span>
            <span
                aria-hidden
                className="grid h-6 w-[24px] shrink-0 place-content-center transition-transform group-open:rotate-45 text-[length:min(1.5rem,32px)] leading-none sm:w-6 sm:text-2xl"
            >
                +
            </span>
        </summary>
        <div className="mt-3 text-muted-foreground hyphens-auto">{answer}</div>
    </details>
);
