import { useState } from "react";
import { motion } from "framer-motion";
import { BadgeIndianRupee, MapPinned, Navigation, Phone, ShieldCheck, Star } from "lucide-react";

const activeStatuses = ["searching", "accepted", "arrived", "started"];

export default function RideCard({
  ride,
  role,
  onAccept,
  onReject,
  onArrived,
  onStart,
  onComplete,
  onCancel,
  onRate,
  onPay,
  onGenerateOtp
}) {
  const [otp, setOtp] = useState("");
  const [review, setReview] = useState("");

  const status = ride.status === "driver_assigned" ? "accepted" : ride.status === "requested" ? "searching" : ride.status;
  const canCancel = activeStatuses.includes(status);
  const directionsUrl =
    ride.pickupGps?.lat && ride.dropGps?.lat
      ? `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${ride.pickupGps.lat}%2C${ride.pickupGps.lng}%3B${ride.dropGps.lat}%2C${ride.dropGps.lng}`
      : `https://www.openstreetmap.org/search?query=${encodeURIComponent(`${ride.pickupLocation} ${ride.dropLocation}`)}`;
  const isDriver = role === "driver";
  const cardClass = isDriver
    ? "panel border-slate-200 bg-white text-slate-950 shadow-sm shadow-slate-950/10"
    : "panel text-slate-900";
  const mutedText = isDriver ? "text-slate-700" : "text-slate-600";
  const subtleIcon = isDriver ? "text-slate-600" : "text-slate-500";
  const accent = isDriver ? "text-brand-700" : "text-brand-700";
  const statusClass = isDriver
    ? "bg-slate-100 text-slate-900 ring-1 ring-slate-200"
    : "bg-slate-100 text-slate-700";
  const fieldClass = isDriver ? "field bg-white text-slate-950 placeholder:text-slate-500" : "field";

  return (
    <motion.div layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className={cardClass}>
      <div className="flex flex-col gap-1 md:flex-row md:items-start md:justify-between">
        <div>
          <p className="flex gap-2 text-sm">
            <MapPinned size={16} className={`mt-0.5 ${accent}`} />
            <span><span className="font-semibold">Pickup:</span> {ride.pickupLocation}</span>
          </p>
          <p className="flex gap-2 text-sm">
            <Navigation size={16} className={`mt-0.5 ${subtleIcon}`} />
            <span><span className="font-semibold">Drop:</span> {ride.dropLocation}</span>
          </p>
        </div>
        <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusClass}`}>
          {status.replace("_", " ")}
        </span>
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <BadgeIndianRupee size={16} className={accent} />
        <span><span className="font-semibold">Fare:</span> Rs {ride.fare}</span>
        {ride.discount ? <span className="text-green-700">Saved Rs {ride.discount}</span> : null}
        {ride.distanceKm ? <span>{ride.distanceKm} km</span> : null}
        {ride.etaMinutes ? <span>{ride.etaMinutes} min</span> : null}
        {ride.vehicleType ? <span className="capitalize">{ride.vehicleType}</span> : null}
      </p>
      {ride.scheduleAt ? (
        <p className={`text-sm ${mutedText}`}>
          <span className="font-semibold">Scheduled:</span> {new Date(ride.scheduleAt).toLocaleString()}
        </p>
      ) : null}
      {ride.driverId?.phone ? (
        <p className="text-sm">
          <Phone size={15} className={`inline ${accent}`} /> <span className="font-semibold">Driver:</span>{" "}
          <a className={`${accent} underline`} href={`tel:${ride.driverId.phone}`}>
            {ride.driverId.phone}
          </a>
        </p>
      ) : null}
      {ride.userId?.phone && role === "driver" ? (
        <p className="text-sm">
          <Phone size={15} className={`inline ${accent}`} /> <span className="font-semibold">Customer:</span>{" "}
          <a className={`${accent} underline`} href={`tel:${ride.userId.phone}`}>
            {ride.userId.phone}
          </a>
        </p>
      ) : null}

      {role === "driver" ? (
        <a className={`mt-2 inline-block text-sm font-semibold underline ${accent}`} href={directionsUrl} target="_blank" rel="noreferrer">
          Open navigation
        </a>
      ) : null}

      {role === "driver" && status === "searching" ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => onAccept?.(ride._id)}>
            Accept
          </button>
          <button className="btn-secondary" onClick={() => onReject?.(ride._id)}>
            Reject
          </button>
        </div>
      ) : null}

      {role === "driver" && status === "accepted" ? (
        <button className="btn-primary mt-3" onClick={() => onArrived?.(ride._id)}>
          Mark Arrived
        </button>
      ) : null}

      {role === "driver" && status === "arrived" ? (
        <div className="mt-3 flex flex-col gap-2 md:flex-row">
          <input className={`${fieldClass} md:max-w-xs`} value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="Ride start OTP" />
          <button className="btn-primary" onClick={() => onStart?.(ride._id, otp)}>
            <ShieldCheck size={17} /> Start Ride
          </button>
        </div>
      ) : null}

      {role === "driver" && status === "started" ? (
        <button className="btn-primary mt-3" onClick={() => onComplete?.(ride._id)}>
          Complete Ride
        </button>
      ) : null}

      {role === "user" && status === "completed" && !ride.rating ? (
        <div className="mt-3">
          <input className="field mb-2" value={review} onChange={(e) => setReview(e.target.value)} placeholder="Optional review" />
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} className="btn-secondary min-h-9 px-3 py-1 text-sm" onClick={() => onRate?.(ride._id, n, review)}>
                <Star size={15} /> {n}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {role === "user" && ride.paymentStatus !== "paid" ? (
        <button className="btn-primary mt-3" onClick={() => onPay?.(ride)}>
          Mark paid ({ride.paymentMode || "mock"})
        </button>
      ) : null}

      {role === "driver" && status === "completed" && ride.paymentMode === "cash" && ride.paymentStatus !== "paid" ? (
        <button className="btn-primary mt-3" onClick={() => onPay?.(ride)}>
          Mark cash paid
        </button>
      ) : null}

      {role === "user" && ["accepted", "arrived"].includes(status) ? (
        <button className="btn-secondary mt-3" onClick={() => onGenerateOtp?.(ride._id)}>
          Send / Show OTP
        </button>
      ) : null}

      {canCancel ? (
        <button className="btn-secondary mt-3" onClick={() => onCancel?.(ride._id)}>
          Cancel ride
        </button>
      ) : null}
    </motion.div>
  );
}
