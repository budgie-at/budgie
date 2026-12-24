/* oxlint-disable lingui/no-unlocalized-strings -- Model URLs and filenames are not user-facing strings */
export const CHAT_MODEL_URL =
    'https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/resolve/f6d5376be1edb4d416d56da11e5397a961aca8ae/Qwen3.5-2B-Q4_K_M.gguf';
export const CHAT_MODEL_FILENAME = 'Qwen3.5-2B-Q4_K_M.gguf';
export const CHAT_CONTEXT_SIZE = 4096;
export const CHAT_QUANTIZED_KV_CACHE = { cache_type_k: 'q8_0', cache_type_v: 'q8_0', flash_attn_type: 'on' } as const;

export const STOP_TOKENS = ['<|im_end|>', '<|endoftext|>'];
export const DEFAULT_MAX_TOKENS = 64;
export const GPU_LAYERS = 99;
export const FINANCE_CHAT_SAMPLING = { temperature: 0.3, top_k: 20, top_p: 0.8 } as const;
export const FINANCE_CHAT_TEXT_RESET = '';
export const GENERATION_CONFIG = { temperature: 0.7, top_k: 20, top_p: 0.8 };
export const BACKGROUND_RELEASE_DELAY_MS = 30_000;
export const MODEL_IDLE_RELEASE_DELAY_MS = 30_000;
