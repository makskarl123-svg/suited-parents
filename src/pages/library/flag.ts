/**
 * The one gate for the Challenge Library in the parent app. Off unless
 * VITE_CHALLENGE_LIBRARY is exactly "on". With it off nothing from the library
 * renders and no library call is made. Everything reads it through
 * `libraryOn()`, so it can later be swapped for a runtime useFeature hook here.
 */
export const LIBRARY_ON = (import.meta.env["VITE_CHALLENGE_LIBRARY"] as string | undefined) === "on";

export function libraryOn(): boolean {
  return LIBRARY_ON;
}
