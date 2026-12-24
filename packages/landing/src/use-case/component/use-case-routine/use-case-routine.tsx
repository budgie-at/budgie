import { UseCaseRoutineStep } from '../use-case-routine-step/use-case-routine-step';

import type { ReactNode } from 'react';

interface Props {
    readonly heading: ReactNode;
    readonly lede: ReactNode;
    readonly action?: ReactNode;
    readonly children: ReactNode;
}

const UseCaseRoutineRoot = ({ heading, lede, action, children }: Props) => (
    <section className="uc-routine">
        <div className="container uc-routine-grid">
            <div className="uc-routine-intro">
                <h2 className="text-2xl md:text-3xl font-bold tracking-tight text-balance">{heading}</h2>
                <p className="mt-4 text-base md:text-lg text-muted-foreground leading-relaxed text-pretty">{lede}</p>
                {action}
            </div>
            <ol className="uc-routine-steps">{children}</ol>
        </div>
    </section>
);

export const UseCaseRoutine = Object.assign(UseCaseRoutineRoot, {
    Step: UseCaseRoutineStep
});
