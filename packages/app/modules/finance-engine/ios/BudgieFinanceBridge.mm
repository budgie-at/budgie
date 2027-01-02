#include "budgie/run_tool_json.hpp"

#import "BudgieFinanceBridge.h"

NSString *BudgieRunFinanceTool(NSString *request) {
    const char *input = request.UTF8String;
    if (!input) {
        return nil;
    }
    try {
        const auto result = budgie::run_tool_json(input);
        return [[NSString alloc] initWithBytes:result.data() length:result.size() encoding:NSUTF8StringEncoding];
    } catch (...) {
        return nil;
    }
}
