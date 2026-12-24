import type { ReactNode } from 'react';

interface Props {
    readonly title: ReactNode;
    readonly children: ReactNode;
}

export const UseCaseRoutineStep = ({ title, children }: Props) => (
    <li className="uc-routine-step">
        <h3 className="uc-routine-step-title">{title}</h3>
        <p className="uc-routine-step-body">{children}</p>
    </li>
);
