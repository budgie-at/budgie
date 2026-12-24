import * as Effect from 'effect/Effect';

const TRANSCRIPTION_TIMEOUT_MS = 5000;

export const withTranscriptionTimeout = <E, R>(transcript: Effect.Effect<string, E, R>, cancelStream: () => void) =>
    transcript.pipe(
        Effect.catchDefect(defect => Effect.as(Effect.logError(defect), '')),
        Effect.timeoutOrElse({ duration: TRANSCRIPTION_TIMEOUT_MS, orElse: () => Effect.as(Effect.sync(cancelStream), '') })
    );
