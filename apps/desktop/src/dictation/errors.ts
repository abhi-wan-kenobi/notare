/**
 * Heuristic for the most common dictation-start failure: engine contention.
 *
 * The dictation orb streams to the internal local-STT (whisper) server. When a
 * batch (re)transcription is already using that engine, the live dictation
 * session can't start and the backend returns a connection/session error. We use
 * this to show a "busy — try again" message instead of dumping the raw backend
 * error string at the user (the raw error is still logged to the console).
 *
 * It is a best-effort classifier over the backend error text, so it errs toward
 * the actionable "busy" message only for signals that plausibly mean contention;
 * anything else falls back to the generic guidance.
 */
export function isLikelyEngineBusyError(rawError?: string): boolean {
  if (!rawError) {
    return false;
  }
  // The native `Error::Session` wrapper prefixes every session failure with
  // "dictation session error: ". Strip it before classifying: otherwise the
  // word "session" alone made unrelated failures (a bad model id, a missing
  // mic) read as engine contention.
  const e = rawError.toLowerCase().replace(/^dictation session error:\s*/, "");
  return (
    e.includes("busy") ||
    e.includes("in use") ||
    e.includes("already") ||
    e.includes("connect") ||
    e.includes("refus") ||
    e.includes("unavailable") ||
    e.includes("timed out") ||
    e.includes("timeout") ||
    /\b(?:http(?:\/[\d.]+)?|status(?: code)?)[: ]+409\b|\b409 conflict\b/.test(
      e,
    )
  );
}
