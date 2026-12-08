/* ============================================================
   Extracts { lat, lng } from a Google Maps URL a user pastes in.
   Handles three cases, in order of precision:
     1. Place-detail pin:  ...!3d13.0108!4d80.2206...
     2. q= query param:    ...?q=13.0108,80.2206
     3. @ viewport center: ...@13.0108,80.2206,17z
   Shortened links (maps.app.goo.gl / goo.gl/maps) are resolved
   first by following the redirect to get the real URL.
   ============================================================ */

export async function extractLatLngFromGoogleMapsUrl(
  inputUrl: string
): Promise<{ lat: number; lng: number } | null> {
  let url = inputUrl.trim();
  if (!url) return null;

  if (/goo\.gl|maps\.app\.goo\.gl/i.test(url)) {
    try {
      const res = await fetch(url, { method: "GET", redirect: "follow" });
      url = res.url || url;
    } catch {
      return null; // couldn't resolve the short link — network issue or invalid link
    }
  }

  // Place-detail pin — most precise, prefer this when present
  const pinMatch = url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (pinMatch) {
    return { lat: parseFloat(pinMatch[1]!), lng: parseFloat(pinMatch[2]!) };
  }

  // ?q=lat,lng or &q=lat,lng
  const qMatch = url.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (qMatch) {
    return { lat: parseFloat(qMatch[1]!), lng: parseFloat(qMatch[2]!) };
  }

  // @lat,lng,zoom — viewport center, least precise fallback
  const atMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (atMatch) {
    return { lat: parseFloat(atMatch[1]!), lng: parseFloat(atMatch[2]!) };
  }

  return null;
}