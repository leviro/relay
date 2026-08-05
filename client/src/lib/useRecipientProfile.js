import { useEffect, useState } from "react";
import { apiJson } from "./api.js";

/**
 * The recipient's real chat photo, name and — where the platform allows it —
 * presence, for the compose preview header.
 *
 * Debounced, because the target changes on every keystroke in the custom
 * number field and the preview re-renders with it. The server answers from a
 * cache and refreshes behind the response, so the cost of being wrong here is
 * an extra indexed read rather than a round trip to WhatsApp — but there is no
 * reason to spend even that on a half-typed number.
 *
 * A failure resolves to `null` rather than throwing: a header with a letter
 * avatar is a working preview, and it is exactly what the real apps show for a
 * contact with no picture.
 *
 * @param {{platform: string, target: string, enabled?: boolean}} params
 * @returns {{profile: object|null, loading: boolean}}
 */
export function useRecipientProfile({ platform, target, enabled = true }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(false);
  // Bumped to ask again after a first response that was still being fetched
  // server-side. A counter rather than a flag on the profile, because the
  // fetch has to re-run and only a dependency change does that.
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!enabled || !target || !platform) {
      setProfile(null);
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;
    // A target only becomes worth looking up once the operator stops typing.
    const timer = setTimeout(
      async () => {
        setLoading(true);
        try {
          const data = await apiJson(
            `/compose/recipient-profile?platform=${encodeURIComponent(platform)}&target=${encodeURIComponent(target)}`,
            { signal: controller.signal },
          );
          if (!cancelled) setProfile(data.profile ?? null);
        } catch {
          if (!cancelled) setProfile(null);
        } finally {
          if (!cancelled) setLoading(false);
        }
        // The first request for an unknown chat only queues the fetch, so it
        // answers `pending`. Ask again shortly after rather than making the
        // operator touch the field to see the photo arrive.
      },
      round === 0 ? 400 : 2500,
    );

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [platform, target, enabled, round]);

  // Reset the round whenever the target changes, so a new recipient gets the
  // short debounce and not the retry delay.
  // biome-ignore lint/correctness/useExhaustiveDependencies: round is the value being reset, reading it here would loop
  useEffect(() => {
    setRound(0);
  }, [platform, target]);

  useEffect(() => {
    if (!profile?.pending || !enabled || round > 2) return;
    setRound((current) => current + 1);
  }, [profile?.pending, enabled, round]);

  return { profile, loading };
}

export default useRecipientProfile;
