import { useSetting } from '../../../settings/hook/use-setting.hook';
import { BudgetWidgetContent } from '../budget-widget-content/budget-widget-content';

export const BudgetWidget = () => {
    const isEnabled = useSetting('isBudgetWidgetEnabled');

    return isEnabled ? <BudgetWidgetContent /> : null;
};
