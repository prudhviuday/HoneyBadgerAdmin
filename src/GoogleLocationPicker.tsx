import { useEffect, useRef, useState } from "react";
import { ExternalLink, Link2, MapPin, Search } from "lucide-react";
import "./GoogleLocationPicker.css";

export type GooglePlaceSelection = {
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  placeId?: string;
  mapsUrl: string;
};

declare global {
  interface Window {
    google?: any;
    __honeybadgerGoogleMapsLoading?: Promise<any>;
  }
}

function loadGoogleMaps(apiKey: string): Promise<any> {
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google.maps);
  if (!window.__honeybadgerGoogleMapsLoading) {
    window.__honeybadgerGoogleMapsLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://maps.googleapis.com/maps/api/js?key=" + encodeURIComponent(apiKey) + "&v=weekly&loading=async";
      script.async = true;
      script.defer = true;
      script.onload = () => window.google?.maps
        ? resolve(window.google.maps)
        : reject(new Error("Google Maps loaded without its JavaScript API."));
      script.onerror = () => reject(new Error("Google Maps could not load. Check the browser API key and enabled APIs."));
      document.head.appendChild(script);
    }).catch(error => {
      window.__honeybadgerGoogleMapsLoading = undefined;
      throw error;
    });
  }
  return window.__honeybadgerGoogleMapsLoading;
}

const GOOGLE_MAPS_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "google.com",
  "www.google.com",
  "maps.google.com",
  "maps.google.co.in",
  "www.google.co.in",
]);

function readCoordinates(url: URL): { latitude: number; longitude: number } | null {
  let match = url.href.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/i);
  if (match) return { latitude: Number(match[1]), longitude: Number(match[2]) };

  match = url.href.match(/!2d(-?\d+(?:\.\d+)?)!3d(-?\d+(?:\.\d+)?)/i);
  if (match) return { latitude: Number(match[2]), longitude: Number(match[1]) };

  match = url.href.match(/@(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/);
  if (match) return { latitude: Number(match[1]), longitude: Number(match[2]) };

  for (const key of ["q", "query", "ll", "center", "destination"]) {
    const value = url.searchParams.get(key);
    if (!value) continue;
    match = value.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (match) return { latitude: Number(match[1]), longitude: Number(match[2]) };
  }
  return null;
}

function placeNameFromUrl(url: URL): string {
  const segment = url.pathname.match(/\/place\/([^/]+)/i)?.[1];
  if (segment) {
    try {
      return decodeURIComponent(segment.replace(/\+/g, " ")).replace(/_/g, " ");
    } catch {
      return segment.replace(/_/g, " ");
    }
  }
  const query = url.searchParams.get("query") || url.searchParams.get("q") || "";
  if (query && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(query)) return query;
  return "Google Maps location";
}

export function GoogleLocationPicker({
  apiKey,
  onSelect,
}: {
  apiKey?: string;
  onSelect: (place: GooglePlaceSelection) => void | Promise<void>;
}) {
  const autocompleteHost = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  const [link, setLink] = useState("");
  const [manualSearch, setManualSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [failure, setFailure] = useState("");

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (!apiKey || !autocompleteHost.current) return;
    let disposed = false;
    let widget: HTMLElement | null = null;

    loadGoogleMaps(apiKey).then(async maps => {
      const places = await maps.importLibrary("places");
      if (disposed || !autocompleteHost.current) return;

      const autocomplete = new places.PlaceAutocompleteElement({
        includedRegionCodes: ["in"],
        requestedRegion: "IN",
        requestedLanguage: "en",
      }) as HTMLElement & { placeholder?: string };
      autocomplete.placeholder = "Search Google Maps for a shop, cafe, mall or landmark…";
      autocomplete.className = "hb-google-place-autocomplete";
      autocomplete.addEventListener("gmp-select", async (event: Event) => {
        const prediction = (event as any).placePrediction;
        if (!prediction) return;

        setBusy(true);
        setFailure("");
        setStatus("Loading the selected place…");
        try {
          const place = prediction.toPlace();
          await place.fetchFields({ fields: ["id", "displayName", "formattedAddress", "location"] });
          const latitude = typeof place.location?.lat === "function" ? place.location.lat() : Number(place.location?.lat);
          const longitude = typeof place.location?.lng === "function" ? place.location.lng() : Number(place.location?.lng);
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            throw new Error("Google did not return coordinates for this place. Try selecting a more specific result.");
          }

          const name = String(place.displayName || "Google Maps place");
          const mapsUrl = "https://www.google.com/maps/search/?api=1&query="
            + encodeURIComponent(name)
            + (place.id ? "&query_place_id=" + encodeURIComponent(String(place.id)) : "");
          await onSelectRef.current({
            name,
            address: String(place.formattedAddress || ""),
            latitude,
            longitude,
            placeId: place.id ? String(place.id) : undefined,
            mapsUrl,
          });
          setStatus("Selected " + name + ". Its address, coordinates and Google Place ID are ready.");
        } catch (error: any) {
          setFailure(error?.message || "Could not read the selected Google place.");
          setStatus("");
        } finally {
          setBusy(false);
        }
      });
      autocomplete.addEventListener("gmp-error", () => {
        setFailure("Google Places rejected the request. Check that Places API (New) is enabled and the key is restricted to this admin website.");
        setStatus("");
      });

      widget = autocomplete;
      autocompleteHost.current.replaceChildren(autocomplete);
      setStatus("Search Google Maps and choose the exact business or place.");
    }).catch((error: any) => {
      if (!disposed) setFailure(error?.message || "Google Maps search could not be loaded.");
    });

    return () => {
      disposed = true;
      autocompleteHost.current?.replaceChildren();
      widget = null;
    };
  }, [apiKey]);

  async function pasteMapsLink() {
    const raw = link.trim();
    if (!raw) {
      setFailure("Paste a Google Maps place or dropped-pin link first.");
      return;
    }

    setBusy(true);
    setFailure("");
    setStatus("Reading Google Maps link…");
    try {
      let parsed = new URL(raw);
      if (parsed.protocol !== "https:" || !GOOGLE_MAPS_HOSTS.has(parsed.hostname.toLowerCase())) {
        throw new Error("Use a Google Maps HTTPS link, such as maps.app.goo.gl or google.com/maps.");
      }

      if (parsed.hostname === "maps.app.goo.gl" || parsed.hostname === "goo.gl") {
        const response = await fetch("/api/maps/resolve?url=" + encodeURIComponent(parsed.toString()), { cache: "no-store" });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.resolvedUrl) {
          throw new Error(body.error || "The short Maps link could not be expanded. Open it in Google Maps and copy the full place link.");
        }
        parsed = new URL(String(body.resolvedUrl));
        if (parsed.protocol !== "https:" || !GOOGLE_MAPS_HOSTS.has(parsed.hostname.toLowerCase())) {
          throw new Error("Google returned an unexpected destination for this Maps link.");
        }
      }

      const coordinates = readCoordinates(parsed);
      if (!coordinates
        || !Number.isFinite(coordinates.latitude)
        || !Number.isFinite(coordinates.longitude)
        || coordinates.latitude < -90 || coordinates.latitude > 90
        || coordinates.longitude < -180 || coordinates.longitude > 180) {
        throw new Error("This link does not contain an exact map pin. Use Google place search above, or copy a dropped-pin/place link that includes its map position.");
      }

      const name = placeNameFromUrl(parsed);
      const placeId = parsed.searchParams.get("query_place_id")
        || parsed.searchParams.get("destination_place_id")
        || parsed.searchParams.get("place_id")
        || undefined;
      await onSelectRef.current({
        name,
        address: "",
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        placeId: placeId || undefined,
        mapsUrl: parsed.toString(),
      });
      setStatus("Loaded " + name + " from the Maps link. Add or correct its name/address below if needed.");
    } catch (error: any) {
      setFailure(error?.message || "Could not read this Google Maps link.");
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  const mapsSearchUrl = "https://www.google.com/maps/search/?api=1&query="
    + encodeURIComponent(manualSearch.trim() || "Chennai");

  return (
    <section className="google-location-picker">
      <div className="google-location-picker-head">
        <div>
          <b><MapPin size={15}/> Choose a Google Maps location</b>
          <small>Search for a real business/place or paste a Google Maps share link. The exact pin coordinates are saved to this campaign.</small>
        </div>
        <a href="https://www.google.com/maps" target="_blank" rel="noreferrer"><ExternalLink size={13}/> Open Maps</a>
      </div>

      {apiKey ? (
        <div ref={autocompleteHost} className="google-place-widget-host">
          <span className="google-location-placeholder"><Search size={14}/> Loading Google Places search…</span>
        </div>
      ) : (
        <div className="google-location-no-key">
          <span>Built-in Google place search is not configured yet. You can still paste a Google Maps link below.</span>
          <div className="google-location-search-row">
            <input value={manualSearch} onChange={event => setManualSearch(event.target.value)} placeholder="Search e.g. Express Avenue, Chennai"/>
            <a className="secondary link-button" href={mapsSearchUrl} target="_blank" rel="noreferrer"><Search size={13}/> Search Maps</a>
          </div>
          <small>For in-form suggestions, add a website-restricted <code>GOOGLE_MAPS_BROWSER_API_KEY</code> Worker variable. The key is intentionally exposed to this browser-only widget and must be restricted by website and API.</small>
        </div>
      )}

      <div className="google-location-paste">
        <label>Paste Google Maps link
          <input value={link} onChange={event => setLink(event.target.value)}
            onKeyDown={event => {
              if (event.key === "Enter") {
                event.preventDefault();
                void pasteMapsLink();
              }
            }}
            placeholder="https://maps.app.goo.gl/… or https://www.google.com/maps/…"/>
        </label>
        <button type="button" className="secondary" onClick={() => void pasteMapsLink()} disabled={busy || !link.trim()}>
          <Link2 size={14}/>{busy ? "Reading…" : "Use this Maps link"}
        </button>
      </div>

      {failure && <div className="google-location-error" role="alert">{failure}</div>}
      {status && !failure && <div className="google-location-status" role="status">{status}</div>}
    </section>
  );
}
