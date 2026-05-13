import { useEffect, useMemo, useRef, useState } from "react";
import { Building2, Bus, Crosshair, History, Landmark, MapPin, Navigation, Train } from "lucide-react";

const RECENT_KEY = "rr_recent_locations";
const SEARCH_CACHE = new Map();
const TYPE_LABELS = ["bus_stop", "station", "railway", "suburb", "neighbourhood", "marketplace", "mall", "school", "hospital", "attraction"];
const CATEGORY_ICONS = {
  bus_stop: Bus,
  railway: Train,
  station: Train,
  attraction: Landmark,
  monument: Landmark,
  mall: Building2,
  marketplace: Building2
};

const readRecent = () => {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
  } catch {
    return [];
  }
};

const saveRecent = (place) => {
  const recent = readRecent().filter((item) => item.label !== place.label);
  localStorage.setItem(RECENT_KEY, JSON.stringify([place, ...recent].slice(0, 6)));
};

const searchNominatim = async (query, near, signal) => {
  if (!query || query.trim().length < 2) return [];
  const cacheKey = `${query.toLowerCase()}|${near?.lat?.toFixed?.(2) || ""}|${near?.lng?.toFixed?.(2) || ""}`;
  if (SEARCH_CACHE.has(cacheKey)) return SEARCH_CACHE.get(cacheKey);
  const params = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    namedetails: "1",
    limit: "7",
    q: query
  });
  if (near?.lat && near?.lng) {
    const delta = 0.18;
    params.set("viewbox", `${near.lng - delta},${near.lat + delta},${near.lng + delta},${near.lat - delta}`);
    params.set("bounded", "0");
  }
  const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
    signal,
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error("Location search unavailable");
  const data = await response.json();
  const queryTokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const scorePlace = (item) => {
    const label = `${item.display_name || ""} ${item.type || ""} ${item.class || ""}`.toLowerCase();
    const tokenHits = queryTokens.filter((token) => label.includes(token)).length;
    const landmarkBoost = ["bus_stop", "railway", "station", "attraction", "monument", "marketplace", "mall"].includes(item.type) ? 3 : 0;
    const importance = Number(item.importance || 0) * 4;
    return tokenHits * 2 + landmarkBoost + importance;
  };
  const results = data.map((item) => ({
    id: item.place_id,
    label: item.display_name,
    type: item.type || item.class,
    category: item.class,
    coords: { lat: Number(item.lat), lng: Number(item.lon) },
    score: scorePlace(item)
  })).sort((a, b) => b.score - a.score);
  SEARCH_CACHE.set(cacheKey, results);
  return results;
};

const highlightMatch = (label, query) => {
  const index = label.toLowerCase().indexOf(query.trim().toLowerCase());
  if (index < 0 || query.trim().length < 2) return label;
  return (
    <>
      {label.slice(0, index)}
      <mark className="rounded bg-green-100 px-0.5 text-brand-900">{label.slice(index, index + query.length)}</mark>
      {label.slice(index + query.length)}
    </>
  );
};

export default function LocationSearch({
  label,
  value,
  placeholder,
  near,
  onChange,
  onSelect,
  onUseCurrent,
  autoFocus = false
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [highlight, setHighlight] = useState(0);
  const inputRef = useRef(null);
  const recent = useMemo(() => readRecent(), [open]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timer = setTimeout(async () => {
      if (!open || value.trim().length < 2) {
        setSuggestions([]);
        return;
      }
      try {
        setLoading(true);
        const results = await searchNominatim(value, near, controller.signal);
        if (!active) return;
        setSuggestions(results);
        setHighlight(0);
      } catch (error) {
        if (active && error.name !== "AbortError") setSuggestions([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [near, open, value]);

  const options = value.trim().length >= 2 ? suggestions : recent;

  const choose = (place) => {
    if (!place) return;
    saveRecent(place);
    onChange(place.label);
    onSelect(place);
    setOpen(false);
  };

  const onKeyDown = (event) => {
    if (!open) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((current) => Math.min(current + 1, options.length - 1));
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((current) => Math.max(current - 1, 0));
    }
    if (event.key === "Enter" && options[highlight]) {
      event.preventDefault();
      choose(options[highlight]);
    }
    if (event.key === "Escape") setOpen(false);
  };

  return (
    <div className="relative">
      <label className="mb-1 block text-sm font-semibold">{label}</label>
      <div className="relative">
        <MapPin className="pointer-events-none absolute left-3 top-3.5 text-slate-400" size={18} />
        <input
          ref={inputRef}
          className="field pl-10"
          value={value}
          autoFocus={autoFocus}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          onChange={(event) => {
            onChange(event.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
        />
      </div>
      {open ? (
        <div className="absolute left-0 right-0 top-[76px] z-[600] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          {onUseCurrent ? (
            <button className="flex w-full items-center gap-3 px-3 py-3 text-left text-sm font-semibold hover:bg-brand-50" type="button" onMouseDown={(event) => event.preventDefault()} onClick={onUseCurrent}>
              <Crosshair size={17} className="text-brand-700" /> Use current location
            </button>
          ) : null}
          {loading ? (
            <div className="space-y-2 px-3 py-3">
              {[0, 1, 2].map((item) => (
                <div key={item} className="flex animate-pulse gap-3">
                  <span className="h-9 w-9 rounded-lg bg-slate-100" />
                  <span className="flex-1 space-y-2">
                    <span className="block h-3 rounded bg-slate-100" />
                    <span className="block h-2 w-1/2 rounded bg-slate-100" />
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          {!loading && !options.length ? <div className="px-3 py-3 text-sm text-slate-500">Try an area, landmark, station, or address.</div> : null}
          {!loading &&
            options.map((place, index) => {
              const Icon = value.trim().length >= 2 ? CATEGORY_ICONS[place.type] || CATEGORY_ICONS[place.category] || Navigation : History;
              const type = TYPE_LABELS.includes(place.type) ? place.type.replace("_", " ") : place.type || "place";
              return (
                <button
                  key={place.id || place.label}
                  type="button"
                  className={`flex w-full gap-3 px-3 py-3 text-left hover:bg-brand-50 ${highlight === index ? "bg-brand-50" : ""}`}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(place)}
                >
                  <Icon size={17} className="mt-0.5 text-brand-700" />
                  <span>
                    <span className="line-clamp-1 block text-sm font-semibold text-slate-800">{highlightMatch(place.label, value)}</span>
                    <span className="text-xs capitalize text-slate-500">{type}</span>
                  </span>
                </button>
              );
            })}
        </div>
      ) : null}
    </div>
  );
}
