#include <jni.h>

#include "budgie/run_tool_json.hpp"

extern "C" JNIEXPORT jbyteArray JNICALL
Java_at_budgie_financeengine_BudgieFinanceEngineModule_runTool(JNIEnv *env, jobject, jbyteArray request) {
    try {
        std::string input(static_cast<size_t>(env->GetArrayLength(request)), '\0');
        env->GetByteArrayRegion(request, 0, static_cast<jsize>(input.size()), reinterpret_cast<jbyte *>(input.data()));
        const auto result = budgie::run_tool_json(input);
        const auto size = static_cast<jsize>(result.size());
        auto *bytes = env->NewByteArray(size);
        if (bytes) {
            env->SetByteArrayRegion(bytes, 0, size, reinterpret_cast<const jbyte *>(result.data()));
        }
        return bytes;
    } catch (...) {
        return nullptr;
    }
}
