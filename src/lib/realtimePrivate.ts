/**
 * Realtime Authorization switch.
 *
 * Today `typing:<id>`, `voice:<id>` and `user:<id>` are PUBLIC broadcast topics: any signed-in account that knows (or
 * guesses / scrapes) an id can listen to, or inject into, that conversation's signaling. The real fix is server side:
 * RLS policies on `realtime.messages` (e.g. `realtime.topic() = 'user:' || auth.uid()::text`), then clients join with
 * `config.private = true`. Joining a private channel WITHOUT those policies is refused by the server, so the switch is
 * off by default: build with `VITE_REALTIME_PRIVATE=true` once the policies are deployed.
 */
export const PRIVATE_CHANNELS: boolean = (import.meta.env.VITE_REALTIME_PRIVATE as string | undefined) === 'true';
