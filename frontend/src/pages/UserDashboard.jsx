import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Bell, CalendarClock, CreditCard, HelpCircle, LayoutDashboard, MapPin, Moon, Navigation, PhoneCall, Sun, User, Wallet, Menu } from "lucide-react";
import toast from "react-hot-toast";
import { apiRequest } from "../api";
import { translations } from "../i18n";
import DashboardSidebar from "../components/DashboardSidebar";
import LocationSearch from "../components/LocationSearch";
import MapPicker from "../components/MapPicker";
import RideCard from "../components/RideCard";
import RideChat from "../components/RideChat";
import NotificationCenter from "../components/NotificationCenter";
import { enqueueAction, flushQueue, getQueueLength } from "../offlineQueue";
import { getSocket } from "../socket";

const VEHICLES = [
  { id: "bike", label: "Bike", detail: "Fastest solo rides" },
  { id: "auto", label: "Auto", detail: "City value" },
  { id: "cab", label: "Cab", detail: "Comfort AC" },
  { id: "suv", label: "SUV", detail: "Group travel" }
];

const SIDEBAR_ITEMS = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "My Rides", icon: Navigation },
  { label: "Payments", icon: CreditCard },
  { label: "Notifications", icon: Bell },
  { label: "Profile", icon: User },
  { label: "Help & Support", icon: HelpCircle }
];

const TIMELINE = [
  { id: "searching", label: "Searching Driver" },
  { id: "accepted", label: "Driver Assigned" },
  { id: "arrived", label: "OTP Verification" },
  { id: "started", label: "Ride In Progress" },
  { id: "completed", label: "Ride Completed" }
];

const haversineKm = (from, to) => {
  if (!from || !to) return null;
  const radiusKm = 6371;
  const toRad = (value) => (Number(value) * Math.PI) / 180;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const lat1 = toRad(from.lat);
  const lat2 = toRad(to.lat);
  const a = Math.sin(dLat / 2) ** 2 + Math.sin(dLng / 2) ** 2 * Math.cos(lat1) * Math.cos(lat2);
  return Number((radiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(2));
};

const etaMinutes = (distanceKm, vehicleType) => {
  if (!distanceKm) return null;
  const speed = vehicleType === "bike" ? 28 : vehicleType === "auto" ? 24 : vehicleType === "suv" ? 30 : 32;
  return Math.max(3, Math.ceil((distanceKm / speed) * 60));
};

export default function UserDashboard({ token, language, user, logout, sidebarOpen, setSidebarOpen }) {
  const t = translations[language];
  const [pickupLocation, setPickupLocation] = useState("");
  const [dropLocation, setDropLocation] = useState("");
  const [scheduleAt, setScheduleAt] = useState("");
  const [paymentMode, setPaymentMode] = useState("cash");
  const [vehicleType, setVehicleType] = useState("auto");
  const [fare, setFare] = useState(null);
  const [estimateDetails, setEstimateDetails] = useState(null);
  const [distanceKm, setDistanceKm] = useState(null);
  const [rides, setRides] = useState([]);
  const [nearbyDrivers, setNearbyDrivers] = useState([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [pickupGps, setPickupGps] = useState(null);
  const [dropGps, setDropGps] = useState(null);
  const [driverLocation, setDriverLocation] = useState(null);
  const [mapMode, setMapMode] = useState("pickup");
  const [activeMenu, setActiveMenu] = useState("Dashboard");
  const [queuedActions, setQueuedActions] = useState(getQueueLength());
  const [mapTheme, setMapTheme] = useState("light");
  const [paymentHistory, setPaymentHistory] = useState([]);
  const [walletBalance, setWalletBalance] = useState(user?.walletBalance || 0);
  const [callTarget, setCallTarget] = useState(null);
  const [notifications, setNotifications] = useState([]);

  const eta = useMemo(() => etaMinutes(distanceKm || haversineKm(pickupGps, dropGps), vehicleType), [distanceKm, pickupGps, dropGps, vehicleType]);
  const activeRide = rides.find((ride) => ["searching", "accepted", "arrived", "started"].includes(ride.status));

  const loadRides = async () => {
    try {
      const data = await apiRequest("/rides/my-rides", { token });
      setRides(data.rides || []);
    } catch (e) {
      toast.error(e.message);
    }
  };

  useEffect(() => {
    loadRides();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!pickupGps) return undefined;
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ lat: pickupGps.lat, lng: pickupGps.lng, vehicleType });
        const data = await apiRequest(`/driver/nearby?${params.toString()}`, { token });
        setNearbyDrivers(data.drivers || []);
      } catch {
        setNearbyDrivers([]);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [pickupGps, token, vehicleType]);

  useEffect(() => {
    const socket = getSocket(token);
    if (!socket) return undefined;
    const refresh = ({ ride }) => {
      setRides((current) => {
        const exists = current.some((item) => item._id === ride._id);
        return exists ? current.map((item) => (item._id === ride._id ? ride : item)) : [ride, ...current];
      });
    };
    const updateLocation = ({ location }) => setDriverLocation(location);
    const events = ["ride:requested", "ride:accepted", "ride:arrived", "ride:started", "ride:completed", "ride:cancelled", "ride:rated", "ride:payment_updated"];
    events.forEach((event) => socket.on(event, refresh));
    socket.on("driver:location", updateLocation);
    return () => {
      events.forEach((event) => socket.off(event, refresh));
      socket.off("driver:location", updateLocation);
    };
  }, [token]);

  useEffect(() => {
    const socket = getSocket(token);
    rides.filter((ride) => ["searching", "accepted", "arrived", "started"].includes(ride.status)).forEach((ride) => socket?.emit("ride:join", ride._id));
  }, [rides, token]);

  useEffect(() => {
    if (activeRide?.driverLocation?.lat) setDriverLocation(activeRide.driverLocation);
  }, [activeRide?.driverLocation, activeRide?._id]);

  useEffect(() => {
    const syncWhenOnline = async () => {
      if (!navigator.onLine) return;
      const result = await flushQueue({
        executor: async (item) => {
          if (item.type === "rideRequest") {
            await apiRequest("/rides/request", { method: "POST", token, body: item.payload });
          }
        }
      });
      if (result.processed > 0) {
        toast.success(`${result.processed} queued action(s) synced`);
        await loadRides();
      }
      setQueuedActions(result.remaining);
    };
    window.addEventListener("online", syncWhenOnline);
    syncWhenOnline();
    return () => window.removeEventListener("online", syncWhenOnline);
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickPoint = (mode, coords) => {
    if (mode === "pickup") {
      setPickupGps(coords);
      setPickupLocation((prev) => prev || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`);
    } else {
      setDropGps(coords);
      setDropLocation((prev) => prev || `${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`);
    }
    setDistanceKm(haversineKm(mode === "pickup" ? coords : pickupGps, mode === "drop" ? coords : dropGps));
  };

  const detectGps = () => {
    if (!navigator.geolocation) {
      toast.error("Geolocation is not supported");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const coords = { lat: position.coords.latitude, lng: position.coords.longitude };
        setPickupGps(coords);
        setPickupLocation(`${coords.lat.toFixed(5)}, ${coords.lng.toFixed(5)}`);
        toast.success("Current location captured");
      },
      () => toast.error("Location permission denied"),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const estimate = async () => {
    if (!pickupLocation || !dropLocation) return;
    try {
      setLoading(true);
      const data = await apiRequest("/rides/estimate-fare", {
        method: "POST",
        token,
        body: { pickupLocation, dropLocation, vehicleType, pickupGps, dropGps }
      });
      setFare(data.fare);
      setEstimateDetails(data);
      setDistanceKm(data.distanceKm);
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!pickupLocation || !dropLocation) return undefined;
    const timer = setTimeout(estimate, 650);
    return () => clearTimeout(timer);
  }, [dropGps, dropLocation, pickupGps, pickupLocation, vehicleType]); // eslint-disable-line react-hooks/exhaustive-deps

  const requestRide = async () => {
    const payload = { pickupLocation, dropLocation, scheduleAt: scheduleAt || null, paymentMode, vehicleType, pickupGps, dropGps };
    if (!navigator.onLine) {
      enqueueAction({ type: "rideRequest", payload });
      setQueuedActions(getQueueLength());
      toast("Offline: ride request queued");
      return;
    }
    try {
      setLoading(true);
      const data = await apiRequest("/rides/request", { method: "POST", token, body: payload });
      setMessage(`Ride requested. Start OTP: ${data.startOtp}`);
      toast.success("Ride requested");
      setPickupLocation("");
      setDropLocation("");
      setScheduleAt("");
      setFare(null);
      setEstimateDetails(null);
      await loadRides();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const cancelRide = async (rideId) => {
    const reason = window.prompt("Cancellation reason");
    if (!reason) return;
    await apiRequest(`/rides/${rideId}/cancel`, { method: "PATCH", token, body: { reason } });
    toast.success("Ride cancelled");
    await loadRides();
  };

  const rateRide = async (rideId, rating, review = "") => {
    await apiRequest(`/rides/${rideId}/rating`, { method: "PATCH", token, body: { rating, review } });
    toast.success("Thanks for your rating");
    await loadRides();
  };

  const mockPay = async (ride) => {
    try {
      setLoading(true);
      const data = await apiRequest("/payments/mock-pay", { method: "POST", token, body: { rideId: ride._id, method: ride.paymentMode || "wallet" } });
      toast.success(data.message || "Payment marked paid");
      await loadRides();
      await loadPayments();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const loadPayments = async () => {
    try {
      const data = await apiRequest("/payments/history", { token });
      setPaymentHistory(data.payments || []);
      setWalletBalance(data.walletBalance || 0);
    } catch {
      setPaymentHistory([]);
    }
  };

  const loadNotifications = async () => {
    try {
      const data = await apiRequest("/notifications", { token });
      setNotifications(data.notifications || []);
    } catch {
      setNotifications([]);
    }
  };

  const topUpWallet = async () => {
    const amount = window.prompt("Wallet top-up amount");
    if (!amount) return;
    const data = await apiRequest("/payments/wallet/topup", { method: "POST", token, body: { amount: Number(amount) } });
    setWalletBalance(data.walletBalance || 0);
    toast.success("Wallet topped up");
    await loadPayments();
  };

  useEffect(() => {
    loadPayments();
    loadNotifications();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const generateOtp = async (rideId) => {
    try {
      setLoading(true);
      const data = await apiRequest("/generate-otp", { method: "POST", token, body: { rideId } });
      setMessage(data.otp ? `OTP sent fallback: ${data.otp}` : data.message);
      toast.success(data.message || "OTP sent");
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const renderContent = () => {
    switch (activeMenu) {
      case "Dashboard":
        return (
          <>
            <div className="panel p-2">
              <MapPicker
                pickupGps={pickupGps}
                dropGps={dropGps}
                driverLocation={driverLocation}
                nearbyDrivers={nearbyDrivers}
                mode={mapMode}
                onPick={pickPoint}
                onRoute={(route) => setDistanceKm(route.distanceKm)}
                mapTheme={mapTheme}
                activeRide={activeRide}
              />
              <div className="mt-3 flex flex-wrap gap-2">
                <button className={mapMode === "pickup" ? "btn-primary" : "btn-secondary"} onClick={() => setMapMode("pickup")}>Pick pickup</button>
                <button className={mapMode === "drop" ? "btn-primary" : "btn-secondary"} onClick={() => setMapMode("drop")}>Pick drop</button>
                <button disabled={loading} className="btn-secondary" onClick={detectGps}>Use current location</button>
                <button className="btn-secondary" onClick={() => setMapTheme((theme) => theme === "light" ? "dark" : "light")}>
                  {mapTheme === "light" ? <Moon size={17} /> : <Sun size={17} />} Map
                </button>
              </div>
              {distanceKm ? <p className="mt-2 text-sm font-semibold text-slate-700">Route: {distanceKm} km | ETA: {eta} min</p> : null}
              {activeRide ? (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-3 rounded-xl border border-brand-100 bg-brand-50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold text-brand-900">Driver tracking</p>
                      <p className="text-xs capitalize text-brand-800">{activeRide.driverId?.name || "Driver"} - {activeRide.status.replace("_", " ")}</p>
                    </div>
                    <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-brand-900">{eta || activeRide.etaMinutes || "--"} min</span>
                  </div>
                  <div className="mt-3 grid grid-cols-5 gap-2">
                    {TIMELINE.map((step) => {
                      const currentIndex = TIMELINE.findIndex((item) => item.id === activeRide.status);
                      const done = currentIndex >= TIMELINE.findIndex((item) => item.id === step.id);
                      return (
                        <span key={step.id} className="min-w-0">
                          <span className={`block h-2 rounded-full ${done ? "bg-brand-700" : "bg-white"}`} />
                          <span className="mt-1 block truncate text-[10px] font-semibold text-brand-900">{step.label}</span>
                        </span>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {activeRide.driverId?.phone ? (
                      <button className="btn-secondary min-h-10 text-sm" onClick={() => setCallTarget({ name: activeRide.driverId.name || "Driver", phone: activeRide.driverId.phone })}>
                        <PhoneCall size={16} /> Call driver
                      </button>
                    ) : null}
                  </div>
                  <RideChat ride={activeRide} token={token} user={user} />
                </motion.div>
              ) : null}
            </div>

            <motion.div initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} className="panel">
              <LocationSearch
                label={t.pickup}
                value={pickupLocation}
                near={pickupGps}
                onChange={setPickupLocation}
                onUseCurrent={detectGps}
                onSelect={(place) => {
                  setPickupLocation(place.label);
                  setPickupGps(place.coords);
                }}
                placeholder="Search pickup, station, landmark"
              />
              <div className="mt-2">
                <LocationSearch
                  label={t.drop}
                  value={dropLocation}
                  near={pickupGps}
                  onChange={setDropLocation}
                  onSelect={(place) => {
                    setDropLocation(place.label);
                    setDropGps(place.coords);
                  }}
                  placeholder="Where to?"
                />
              </div>
              <label className="mb-1 mt-2 block text-sm font-semibold">{t.scheduleRide}</label>
              <div className="relative">
                <CalendarClock className="pointer-events-none absolute left-3 top-3.5 text-slate-400" size={18} />
                <input className="field pl-10" type="datetime-local" value={scheduleAt} onChange={(e) => setScheduleAt(e.target.value)} />
              </div>
              <label className="mb-1 mt-2 block text-sm font-semibold">{t.paymentMode}</label>
              <select className="field" value={paymentMode} onChange={(e) => setPaymentMode(e.target.value)}>
                <option value="cash">Cash</option>
                <option value="wallet">Mock wallet</option>
                <option value="upi">Mock UPI</option>
              </select>
              <label className="mb-1 mt-2 block text-sm font-semibold">Vehicle type</label>
              <div className="grid grid-cols-2 gap-2">
                {VEHICLES.map((vehicle) => (
                  <button key={vehicle.id} className={`${vehicleType === vehicle.id ? "border-brand-700 bg-brand-50 text-brand-900 shadow-sm" : "border-slate-200 bg-white hover:border-brand-500"} rounded-xl border p-3 text-left transition hover:-translate-y-0.5`} onClick={() => setVehicleType(vehicle.id)}>
                    <span className="flex items-center justify-between font-bold">
                      {vehicle.label}
                      <span className="text-xs text-brand-700">{eta || "--"} min</span>
                    </span>
                    <span className="text-xs text-slate-500">{vehicle.detail}</span>
                    <span className="mt-2 block text-sm font-bold">Rs {estimateDetails?.vehicleType === vehicle.id ? estimateDetails.fare : fare || "--"}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button disabled={loading} className="btn-secondary" onClick={estimate}>{t.estimateFare}</button>
                <button disabled={loading} className="btn-primary" onClick={requestRide}>{loading ? "Please wait..." : t.bookRide}</button>
              </div>
              {estimateDetails ? (
                <div className="mt-2 rounded-xl bg-green-50 p-3 text-sm text-green-900">
                  <p className="font-bold">Estimated fare: Rs {estimateDetails.fare} {distanceKm ? `(${distanceKm} km, ${eta} min)` : ""}</p>
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                    <span>Base + distance</span><span className="text-right">Rs {estimateDetails.subtotal}</span>
                    <span>Platform fee</span><span className="text-right">Included</span>
                    <span>Surge</span><span className="text-right">{estimateDetails.demandMultiplier}x</span>
                  </div>
                </div>
              ) : null}
              <div className="mt-3 rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-2 text-sm font-bold"><Wallet size={17} className="text-brand-700" /> Wallet: Rs {walletBalance}</p>
                  <button className="btn-secondary min-h-9 px-3 py-1 text-sm" onClick={topUpWallet}>Top up</button>
                </div>
                {paymentHistory.slice(0, 3).map((payment) => (
                  <p key={payment._id} className="mt-2 truncate text-xs text-slate-500">
                    {payment.description || payment.type} - Rs {payment.amount}
                  </p>
                ))}
              </div>
              {queuedActions > 0 ? <p className="mt-2 text-sm text-amber-700">Queued offline actions: {queuedActions}</p> : null}
              {message ? <p className="mt-2 rounded-lg bg-green-50 p-2 text-sm font-semibold text-green-800">{message}</p> : null}
            </motion.div>
          </>
        );
      case "My Rides":
        return (
          <div className="panel">
            <h3 className="mb-3 text-lg font-bold">My Rides</h3>
            {!rides.length && <div className="text-sm text-slate-500">No rides yet. Choose pickup/drop on the map and book your first ride.</div>}
            {loading && <div className="h-20 animate-pulse" />}
            {rides.map((ride) => (
              <RideCard key={ride._id} ride={ride} role="user" onRate={rateRide} onPay={mockPay} onCancel={cancelRide} onGenerateOtp={generateOtp} />
            ))}
          </div>
        );
      case "Payments":
        return (
          <div className="panel">
            <h3 className="mb-3 text-lg font-bold">Payments</h3>
            <div className="rounded-lg border border-slate-200 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-lg font-bold"><Wallet size={20} className="text-brand-700" /> Wallet Balance: Rs {walletBalance}</p>
                <button className="btn-primary" onClick={topUpWallet}>Top up</button>
              </div>
              <p className="mt-2 text-sm text-slate-600">Add money to your wallet for quick payments</p>
            </div>
            <h4 className="mb-2 mt-4 font-bold">Payment History</h4>
            {!paymentHistory.length && <div className="text-sm text-slate-500">No payments yet.</div>}
            {paymentHistory.map((payment) => (
              <div key={payment._id} className="mt-2 rounded-lg border border-slate-200 p-3">
                <p className="font-semibold">{payment.description || payment.type}</p>
                <p className="text-sm text-slate-600">Amount: Rs {payment.amount} | Date: {new Date(payment.createdAt).toLocaleDateString()}</p>
              </div>
            ))}
          </div>
        );
      case "Notifications":
        return (
          <div className="panel">
            <h3 className="mb-3 text-lg font-bold">Notifications</h3>
            {!notifications.length && <div className="text-sm text-slate-500">No notifications yet.</div>}
            {notifications.map((notification) => (
              <div key={notification._id} className={`mt-2 rounded-lg border p-3 ${notification.readAt ? "border-slate-200 bg-white" : "border-brand-200 bg-brand-50"}`}>
                <p className="font-semibold">{notification.title}</p>
                <p className="text-sm text-slate-600">{notification.message}</p>
                <p className="mt-1 text-xs text-slate-500">{new Date(notification.createdAt).toLocaleString()}</p>
              </div>
            ))}
          </div>
        );
      case "Profile":
        return (
          <div className="panel">
            <h3 className="mb-3 text-lg font-bold">Profile</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-semibold">Name</label>
                <p className="mt-1 text-slate-700">{user?.name || "N/A"}</p>
              </div>
              <div>
                <label className="block text-sm font-semibold">Email</label>
                <p className="mt-1 text-slate-700">{user?.email || "N/A"}</p>
              </div>
              <div>
                <label className="block text-sm font-semibold">Phone</label>
                <p className="mt-1 text-slate-700">{user?.phone || "N/A"}</p>
              </div>
              <div>
                <label className="block text-sm font-semibold">Wallet Balance</label>
                <p className="mt-1 text-slate-700">Rs {walletBalance}</p>
              </div>
            </div>
          </div>
        );
      case "Help & Support":
        return (
          <div className="panel">
            <h3 className="mb-3 text-lg font-bold">Help & Support</h3>
            <div className="space-y-3 text-sm text-slate-700">
              <p>If you need help, contact our support team:</p>
              <p>Email: support@ruralride.com</p>
              <p>Phone: +91-1234567890</p>
              <p>Or use the chat in active rides.</p>
            </div>
          </div>
        );
      default:
        return <div className="panel">Select a menu item</div>;
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-3 pb-20 md:pb-8">
      <div className="mb-4 flex flex-col justify-between gap-2 md:flex-row md:items-end">
        <div className="flex items-center gap-2">
          <button className="xl:hidden grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700" onClick={() => setSidebarOpen(true)}>
            <Menu size={18} />
          </button>
          <div>
            <p className="text-sm font-semibold text-brand-700">Customer cockpit</p>
            <h2 className="text-2xl font-bold tracking-tight">{activeMenu}</h2>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-sm font-semibold shadow-sm">
          <Bell size={17} className="text-brand-700" /> Real-time ride updates active
        </div>
      </div>

      {activeMenu === "Dashboard" ? (
        <div className="grid gap-3 xl:grid-cols-[250px_1fr_360px]">
          <DashboardSidebar
            items={SIDEBAR_ITEMS}
            active={activeMenu}
            onSelect={setActiveMenu}
            user={user}
            logout={logout}
            open={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
          />
          {renderContent()}
        </div>
      ) : (
        <div className="grid gap-3 xl:grid-cols-[250px_1fr]">
          <DashboardSidebar
            items={SIDEBAR_ITEMS}
            active={activeMenu}
            onSelect={setActiveMenu}
            user={user}
            logout={logout}
            open={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
          />
          {renderContent()}
        </div>
      )}

      <nav className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-3 border-t border-slate-200 bg-white p-2 shadow md:hidden">
        <button className="grid place-items-center text-xs font-semibold text-brand-700" onClick={() => setActiveMenu("Dashboard")}><MapPin size={19} />Book</button>
        <button className="grid place-items-center text-xs font-semibold text-slate-600" onClick={() => setActiveMenu("My Rides")}><Navigation size={19} />Rides</button>
        <button className="grid place-items-center text-xs font-semibold text-slate-600" onClick={() => setActiveMenu("Payments")}><CreditCard size={19} />Pay</button>
      </nav>
      {callTarget ? (
        <div className="fixed inset-0 z-[700] grid place-items-center bg-slate-950/50 p-4">
          <motion.div initial={{ scale: 0.92, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="w-full max-w-sm rounded-xl bg-white p-5 text-center shadow-2xl">
            <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-50 text-brand-700">
              <PhoneCall size={24} />
            </div>
            <h3 className="mt-3 text-lg font-bold">Calling {callTarget.name}</h3>
            <p className="mt-1 text-sm font-semibold text-slate-600">{callTarget.phone.replace(/.(?=.{4})/g, "*")}</p>
            <div className="mt-4 flex justify-center gap-2">
              <a className="btn-primary" href={`tel:${callTarget.phone}`}>Start call</a>
              <button className="btn-secondary" onClick={() => setCallTarget(null)}>Close</button>
            </div>
          </motion.div>
        </div>
      ) : null}
    </div>
  );
}
