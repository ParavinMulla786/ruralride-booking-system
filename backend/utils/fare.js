const vehicleRates = {
  bike: { base: 25, perKm: 9 },
  auto: { base: 40, perKm: 14 },
  cab: { base: 55, perKm: 18 },
  suv: { base: 85, perKm: 26 },
  mini: { base: 55, perKm: 18 },
  sedan: { base: 70, perKm: 22 }
};

export const haversineKm = (from, to) => {
  if (![from?.lat, from?.lng, to?.lat, to?.lng].every((value) => Number.isFinite(Number(value)))) return null;
  const radiusKm = 6371;
  const toRad = (value) => (Number(value) * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return radiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const estimateFare = (pickupText, dropText, options = {}) => {
  const vehicleType = vehicleRates[options.vehicleType] ? options.vehicleType : "auto";
  const rate = vehicleRates[vehicleType];
  const gpsDistance = haversineKm(options.pickupGps, options.dropGps);
  const fallbackDistance = Math.min(18, Math.max(2, ((pickupText?.length || 0) + (dropText?.length || 0)) / 8));
  const distanceKm = Number((gpsDistance || fallbackDistance).toFixed(2));
  const demandMultiplier = Number(options.demandMultiplier || 1);
  const subtotal = Math.ceil((rate.base + distanceKm * rate.perKm) * demandMultiplier);
  const discount = 0;
  const fare = Math.max(20, subtotal);
  const speed = vehicleType === "bike" ? 28 : vehicleType === "auto" ? 24 : vehicleType === "suv" ? 30 : 32;
  const etaMinutes = Math.max(3, Math.ceil((distanceKm / speed) * 60));
  return { fare, subtotal, discount, distanceKm, etaMinutes, vehicleType, demandMultiplier };
};
