import { ComparisonTableBody } from './comparison-table-body';
import { ComparisonTableHeader } from './comparison-table-header';

export const ComparisonTable = () => (
    <div className="max-w-4xl">
        <div className="overflow-x-auto">
            <table className="w-full min-w-72 table-fixed border-collapse break-words hyphens-auto sm:table-auto sm:break-normal sm:hyphens-manual">
                <ComparisonTableHeader />
                <ComparisonTableBody />
            </table>
        </div>
    </div>
);
