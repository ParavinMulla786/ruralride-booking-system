import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { Car, Crosshair } from "lucide-react";
import { MapContainer, Marker, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import markerIcon2x from "leaflet/dist/images/marker-icon-2x.png";
import markerIcon from "leaflet/dist/images/marker-icon.png";
import markerShadow from "leaflet/dist/images/marker-shadow.png";

const defaultCenter = [20.5937, 78.9629];

L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow
});

const nearbyDriverIcon = L.divIcon({
  className: "",
  html: '<div style="height:30px;width:30px;border-radius:999px;background:#111827;color:white;display:grid;place-items:center;border:3px solid #22c55e;font-size:10px;box-shadow:0 10px 24px rgba(15,23,42,.25)">CAR</div>',
  iconSize: [30, 30],
  iconAnchor: [15, 15]
});

const pulseIcon = (color) =>
  L.divIcon({
    className: "",
    html: `<div style="position:relative;height:24px;width:24px"><span style="position:absolute;inset:0;border-radius:999px;background:${color};opacity:.22;animation:rrPulse 1.4s ease-out infinite"></span><span style="position:absolute;left:7px;top:7px;height:10px;width:10px;border-radius:999px;background:${color};border:2px solid white"></span></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });

const bearingDeg = (from, to) => {
  if (!from || !to) return 0;
  const toRad = (value) => (Number(value) * Math.PI) / 180;
  const toDeg = (value) => (value * 180) / Math.PI;
  const y = Math.sin(toRad(to.lng - from.lng)) * Math.cos(toRad(to.lat));
  const x =
    Math.cos(toRad(from.lat)) * Math.sin(toRad(to.lat)) -
    Math.sin(toRad(from.lat)) * Math.cos(toRad(to.lat)) * Math.cos(toRad(to.lng - from.lng));
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
};

const animatedVehicleIcon = (rotation) =>
  L.divIcon({
    className: "",
    html: `<div style="height:38px;width:38px;border-radius:999px;background:#111827;color:white;display:grid;place-items:center;border:3px solid #22c55e;box-shadow:0 12px 28px rgba(15,23,42,.28);transform:rotate(${rotation}deg)"><div style="height:0;width:0;border-left:7px solid transparent;border-right:7px solid transparent;border-bottom:17px solid white"></div></div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19]
  });

function ClickHandler({ mode, onPick }) {
  useMapEvents({
    click(event) {
      onPick(mode, { lat: event.latlng.lat, lng: event.latlng.lng });
    }
  });
  return null;
}

function FitRoute({ pickupGps, dropGps, driverLocation }) {
  const map = useMap();
  useEffect(() => {
    const points = [pickupGps, dropGps, driverLocation].filter(Boolean).map((point) => [point.lat, point.lng]);
    if (points.length >= 2) map.fitBounds(points, { padding: [42, 42], maxZoom: 15 });
    if (points.length === 1) map.flyTo(points[0], 14, { duration: 0.7 });
  }, [dropGps, driverLocation, map, pickupGps]);
  return null;
}

function RecenterControl({ pickupGps }) {
  const map = useMap();
  return (
    <button
      className="absolute bottom-3 right-3 z-[450] grid h-11 w-11 place-items-center rounded-xl bg-white text-slate-800 shadow-lg"
      onClick={() => pickupGps && map.flyTo([pickupGps.lat, pickupGps.lng], 15, { duration: 0.8 })}
      title="Recenter"
      type="button"
    >
      {pickupGps ? <Crosshair size={19} /> : <Car size={19} />}
    </button>
  );
}

function AnimatedDriverMarker({ location }) {
  const markerRef = useRef(null);
  const previousRef = useRef(location);
  const [display, setDisplay] = useState(location);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    if (!location) return undefined;
    const from = previousRef.current || location;
    const to = location;
    const start = performance.now();
    const duration = 1200;
    setRotation(bearingDeg(from, to));
    let frame;
    const tick = (now) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - progress) ** 3;
      const next = {
        lat: from.lat + (to.lat - from.lat) * eased,
        lng: from.lng + (to.lng - from.lng) * eased
      };
      setDisplay(next);
      markerRef.current?.setLatLng([next.lat, next.lng]);
      if (progress < 1) frame = requestAnimationFrame(tick);
      else previousRef.current = to;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [location]);

  if (!display) return null;
  return (
    <Marker ref={markerRef} icon={animatedVehicleIcon(rotation)} position={[display.lat, display.lng]}>
      <Popup>Driver live location</Popup>
    </Marker>
  );
}

const getRoute = async (pickupGps, dropGps, signal) => {
  if (!pickupGps || !dropGps) return null;
  const url = `https://router.project-osrm.org/route/v1/driving/${pickupGps.lng},${pickupGps.lat};${dropGps.lng},${dropGps.lat}?overview=full&geometries=geojson`;
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Route service unavailable");
  const data = await response.json();
  const route = data.routes?.[0];
  if (!route) return null;
  return {
    coordinates: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: Number((route.distance / 1000).toFixed(2)),
    etaMinutes: Math.max(1, Math.ceil(route.duration / 60))
  };
};

const tileThemes = {
  light: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  dark: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
};

export default function MapPicker({ pickupGps, dropGps, driverLocation, nearbyDrivers = [], mode, onPick, onRoute, mapTheme = "light", activeRide }) {
  const [route, setRoute] = useState(null);
  const onRouteRef = useRef(onRoute);
  const center = pickupGps ? [pickupGps.lat, pickupGps.lng] : defaultCenter;
  const fallbackRoute = pickupGps && dropGps ? [[pickupGps.lat, pickupGps.lng], [dropGps.lat, dropGps.lng]] : [];
  const routePositions = route?.coordinates?.length ? route.coordinates : fallbackRoute;

  useEffect(() => {
    onRouteRef.current = onRoute;
  }, [onRoute]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    getRoute(pickupGps, dropGps, controller.signal)
      .then((result) => {
        if (!active || !result) return;
        setRoute(result);
        onRouteRef.current?.(result);
      })
      .catch((error) => {
        if (error.name !== "AbortError") setRoute(null);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [dropGps, pickupGps]);

  const drivers = useMemo(
    () =>
      nearbyDrivers
        .map((driver) => {
          const coordinates = driver.currentLocation?.coordinates;
          if (coordinates?.length === 2) return { ...driver, lat: coordinates[1], lng: coordinates[0] };
          if (driver.lat && driver.lng) return driver;
          return null;
        })
        .filter(Boolean),
    [nearbyDrivers]
  );

  return (
    <div className="relative h-[420px] overflow-hidden rounded-lg border border-slate-200 bg-slate-100 md:h-[calc(100vh-210px)]">
      <MapContainer center={center} zoom={pickupGps ? 13 : 5} className="h-full w-full" zoomControl>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url={tileThemes[mapTheme] || tileThemes.light}
        />
        <FitRoute pickupGps={pickupGps} dropGps={dropGps} driverLocation={driverLocation} />
        <RecenterControl pickupGps={pickupGps} />
        <ClickHandler mode={mode} onPick={onPick} />
        {pickupGps ? (
          <Marker icon={pulseIcon("#16a34a")} position={[pickupGps.lat, pickupGps.lng]}>
            <Tooltip>Pickup</Tooltip>
          </Marker>
        ) : null}
        {dropGps ? (
          <Marker icon={pulseIcon("#0f172a")} position={[dropGps.lat, dropGps.lng]}>
            <Tooltip>Drop</Tooltip>
          </Marker>
        ) : null}
        {driverLocation ? <AnimatedDriverMarker location={driverLocation} /> : null}
        {drivers.map((driver) => (
          <Marker key={driver._id || `${driver.lat}-${driver.lng}`} icon={nearbyDriverIcon} position={[driver.lat, driver.lng]}>
            <Popup>{driver.userId?.name || "Nearby driver"}</Popup>
          </Marker>
        ))}
        {driverLocation && pickupGps ? (
          <Polyline positions={[[driverLocation.lat, driverLocation.lng], [pickupGps.lat, pickupGps.lng]]} pathOptions={{ color: "#0f172a", weight: 4, dashArray: "8 10", opacity: 0.75 }} />
        ) : null}
        {routePositions.length ? <Polyline positions={routePositions} pathOptions={{ color: "#16a34a", weight: 6, opacity: 0.9 }} /> : null}
      </MapContainer>
      <div className="absolute left-3 top-3 z-[450] flex flex-wrap gap-2">
        <span className="rounded-xl bg-white px-3 py-2 text-xs font-semibold shadow">
          {mode === "pickup" ? "Tap map for pickup" : "Tap map for drop"}
        </span>
        {route ? (
          <span className="rounded-xl bg-white px-3 py-2 text-xs font-semibold shadow">
            {route.distanceKm} km - {route.etaMinutes} min
          </span>
        ) : null}
        {activeRide ? (
          <span className="rounded-xl bg-white px-3 py-2 text-xs font-semibold capitalize text-brand-800 shadow">
            {activeRide.status.replace("_", " ")}
          </span>
        ) : null}
      </div>
    </div>
  );
}
