// The idle timeout (15 minutes without a tap logs you out) keeps the last activity time on the phone.
// A fresh log in or sign up starts that clock again, and logging out forgets it. Without this, an old time left by an
// earlier login on the same phone logged a brand-new partner out a moment after signing up ("Please log in").
export const LAST_ACTIVE_KEY = "lastpick-last-active";
export function loginClock(loggedIn) {
  try {
    if (loggedIn) localStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
    else localStorage.removeItem(LAST_ACTIVE_KEY);
  } catch { /* private mode */ }
}
