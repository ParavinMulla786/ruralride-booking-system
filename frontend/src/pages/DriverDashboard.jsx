import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  BadgeCheck,
  BarChart3,
  Bell,
  Bike,
  CheckCircle2,
  History,
  IndianRupee,
  MapPin,
  Power,
  Settings,
  Upload
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import toast from "react-hot-toast";
import { apiRequest } from "../api";
import DashboardSidebar from "../components/DashboardSidebar";
import RideCard from "../components/RideCard";
import { getSocket } from "../socket";

const DRIVER_ITEMS = [
  { label: "Dashboard", icon: Activity },
  { label: "Ride Requests", icon: Bike },
  { label: "Earnings", icon: IndianRupee },
  { label: "Ride History", icon: History },
  { label: "Analytics", icon: BarChart3 },
  { label: "Notifications", icon: Bell },
  { label: "Vehicle Profile", icon: BadgeCheck },
  { label: "Settings", icon: Settings }
];

const ACTIVE_STATUSES = ["searching", "accepted", "arrived", "started"];
const chartTooltipProps = {
  cursor: { fill: "rgba(34, 197, 94, 0.08)" },
  contentStyle: {
    backgroundColor: "#0f172a",
    border: "1px solid #334155",
    borderRadius: "8px",
    color: "#f8fafc"
  },
  labelStyle: { color: "#bbf7d0", fontWeight: 700 },
  itemStyle: { color: "#f8fafc" }
};

const emptyProfileForm = {
  vehicle: { model: "", number: "", type: "auto" },
  license: "",
  phone: "",
  photoUrl: "",
  vehicleImageUrl: "",
  licenseFile: null
};

const looksLikePhone = (value) => /^[+]?[0-9\s-]{7,15}$/.test(value);
const looksLikeUrl = (value) => {
  if (!value) return true;
  try {
    new URL(value.includes("://") ? value : `https://${value}`);
    return value.includes(".");
  } catch {
    return false;
  }
};

const mergeRides = (...rideLists) => {
  const map = new Map();
  rideLists.flat().filter(Boolean).forEach((ride) => map.set(ride._id, ride));
  return Array.from(map.values()).sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
};

const getCurrentPosition = () =>
  new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          lat: position.coords.latitude,
          lng: position.coords.longitude
        }),
      () => resolve(null),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 12000 }
    );
  });

export default function DriverDashboard({ token, user, logout, sidebarOpen, setSidebarOpen }) {
  const [profileForm, setProfileForm] = useState(emptyProfileForm);
  const [profile, setProfile] = useState(null);
  const [rides, setRides] = useState([]);
  const [earnings, setEarnings] = useState({ daily: 0, weekly: 0, monthly: 0, total: 0 });
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [activeMenu, setActiveMenu] = useState("Dashboard");

  const activeRides = useMemo(() => rides.filter((ride) => ACTIVE_STATUSES.includes(ride.status)), [rides]);
  const completedRides = useMemo(() => rides.filter((ride) => ride.status === "completed"), [rides]);
  const historicalRides = useMemo(() => rides.filter((ride) => !ACTIVE_STATUSES.includes(ride.status)), [rides]);
  const acceptanceRate = profile?.totalRideRequests
    ? Math.round(((profile.acceptedRideRequests || 0) / profile.totalRideRequests) * 100)
    : 0;
  const completionRate = profile?.acceptedRideRequests
    ? Math.round(((profile.completedRides || 0) / profile.acceptedRideRequests) * 100)
    : 0;

  const load = async () => {
    if (!token) return;
    try {
      const [profileRes, requestsRes, ridesRes, earningRes] = await Promise.all([
        apiRequest("/driver/profile", { token }),
        apiRequest("/driver/requests", { token }),
        apiRequest("/rides/my-rides", { token }),
        apiRequest("/driver/earnings", { token })
      ]);
      setProfile(profileRes.profile);
      setRides(mergeRides(requestsRes.rides || [], ridesRes.rides || [], earningRes.rides || []));
      setEarnings({
        daily: earningRes.daily || 0,
        weekly: earningRes.weekly || 0,
        monthly: earningRes.monthly || 0,
        total: earningRes.total || 0
      });
    } catch (e) {
      toast.error(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!profile) return;
    setProfileForm({
      vehicle: {
        model: profile.vehicle?.model || "",
        number: profile.vehicle?.number || "",
        type: profile.vehicle?.type || "auto"
      },
      license: profile.license || "",
      phone: profile.phone || user?.phone || "",
      photoUrl: profile.photoUrl || "",
      vehicleImageUrl: profile.vehicleImageUrl || "",
      licenseFile: profile.licenseFile || null
    });
  }, [profile, user?.phone]);

  useEffect(() => {
    const socket = getSocket(token);
    if (!socket) return undefined;
    const refresh = ({ ride }) => {
      setRides((current) => {
        const exists = current.some((item) => item._id === ride._id);
        return exists ? current.map((item) => (item._id === ride._id ? ride : item)) : [ride, ...current];
      });
    };
    const updateProfile = ({ profile: approvedProfile }) => setProfile(approvedProfile);
    const events = ["ride:assigned", "ride:accepted", "ride:arrived", "ride:started", "ride:completed", "ride:cancelled", "ride:requested"];
    events.forEach((event) => socket.on(event, refresh));
    socket.on("driver:approval", updateProfile);
    socket.on("driver:online", updateProfile);
    socket.on("driver:offline", updateProfile);
    return () => {
      events.forEach((event) => socket.off(event, refresh));
      socket.off("driver:approval", updateProfile);
      socket.off("driver:online", updateProfile);
      socket.off("driver:offline", updateProfile);
    };
  }, [token]);

  useEffect(() => {
    if (!profile?.isOnline || !navigator.geolocation) return undefined;
    const socket = getSocket(token);
    socket?.emit("driver:online");
    const activeRide = rides.find((ride) => ["accepted", "arrived", "started"].includes(ride.status));
    const watcher = navigator.geolocation.watchPosition(
      (position) => {
        const payload = {
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          rideId: activeRide?._id
        };
        apiRequest("/driver/location", { method: "PATCH", token, body: payload }).catch(() => {});
        socket?.emit("driver:location", { rideId: activeRide?._id, location: payload });
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watcher);
      socket?.emit("driver:offline");
    };
  }, [profile?.isOnline, rides, token]);

  const saveProfile = async () => {
    const vehicleModel = profileForm.vehicle.model.trim();
    const vehicleNumber = profileForm.vehicle.number.trim();
    const license = profileForm.license.trim();
    const phone = profileForm.phone.trim();
    const photoUrl = profileForm.photoUrl.trim();
    const vehicleImageUrl = profileForm.vehicleImageUrl.trim();

    if (!vehicleModel || vehicleNumber.length < 4 || license.length < 4) {
      toast.error("Enter vehicle model, vehicle number, and license number before submitting.");
      return;
    }

    if (phone && !looksLikePhone(phone)) {
      toast.error("Enter a valid phone number, or leave it blank.");
      return;
    }

    const profilePayload = {
      vehicle: {
        ...profileForm.vehicle,
        model: vehicleModel,
        number: vehicleNumber
      },
      license,
      ...(phone ? { phone } : {}),
      ...(looksLikeUrl(photoUrl) ? { photoUrl } : {}),
      ...(looksLikeUrl(vehicleImageUrl) ? { vehicleImageUrl } : {}),
      ...(profileForm.licenseFile?.dataUrl ? { licenseFile: profileForm.licenseFile } : {})
    };

    try {
      setLoading(true);
      await apiRequest("/driver/profile", {
        method: "POST",
        token,
        body: profilePayload
      });
      setMessage("Driver profile submitted for admin approval.");
      toast.success("Profile saved");
      await load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const toggleOnline = async () => {
    if (!profile) {
      toast.error("Submit your driver profile before changing availability");
      setActiveMenu("Vehicle Profile");
      return;
    }
    if (profile.status !== "approved") {
      toast.error(profile.status === "rejected" ? "Driver profile was rejected. Update and resubmit it." : "Admin approval is required before going online");
      setActiveMenu("Vehicle Profile");
      return;
    }
    try {
      setLoading(true);
      const nextOnline = !profile?.isOnline;
      const coords = nextOnline ? await getCurrentPosition() : null;
      await apiRequest("/driver/availability", {
        method: "PATCH",
        token,
        body: { isOnline: nextOnline, ...(coords || {}) }
      });
      toast.success(nextOnline && !coords ? "Online. Enable location for better ride matching." : "Availability updated");
      await load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const runRideAction = async (action) => {
    try {
      setLoading(true);
      await action();
      await load();
    } catch (e) {
      toast.error(e.message);
    } finally {
      setLoading(false);
    }
  };

  const acceptRide = (rideId) => runRideAction(() => apiRequest(`/rides/${rideId}/accept`, { method: "PATCH", token }));
  const rejectRide = (rideId) => runRideAction(() => apiRequest(`/rides/${rideId}/reject`, { method: "PATCH", token }));
  const completeRide = (rideId) => runRideAction(() => apiRequest(`/rides/${rideId}/complete`, { method: "PATCH", token }));
  const markArrived = (rideId) => runRideAction(() => apiRequest(`/rides/${rideId}/arrived`, { method: "PATCH", token }));
  const startRide = (rideId, otp) => runRideAction(() => apiRequest(`/rides/${rideId}/start`, { method: "PATCH", token, body: { otp } }));
  const cancelRide = (rideId) => {
    const reason = window.prompt("Cancellation reason");
    if (!reason) return;
    runRideAction(() => apiRequest(`/rides/${rideId}/cancel`, { method: "PATCH", token, body: { reason } }));
  };

  const markCashPaid = (ride) =>
    runRideAction(async () => {
      const data = await apiRequest("/payments/mock-pay", { method: "POST", token, body: { rideId: ride._id, method: "cash" } });
      toast.success(data.message || "Cash payment marked paid");
    });

  const handleLicenseFile = (file) => {
    if (!file) return;
    if (file.size > 500000) {
      toast.error("License image must be under 500 KB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setProfileForm((prev) => ({
        ...prev,
        licenseFile: { name: file.name, type: file.type, size: file.size, dataUrl: reader.result }
      }));
    };
    reader.readAsDataURL(file);
  };

  const renderRideList = (items, emptyText) => (
    <div className="grid gap-3 lg:grid-cols-2">
      {!items.length ? <div className="panel bg-white text-sm font-medium text-slate-950">{emptyText}</div> : null}
      {items.map((ride) => (
        <RideCard
          key={ride._id}
          ride={ride}
          role="driver"
          onAccept={acceptRide}
          onReject={rejectRide}
          onArrived={markArrived}
          onStart={startRide}
          onComplete={completeRide}
          onCancel={cancelRide}
          onPay={markCashPaid}
        />
      ))}
    </div>
  );

  const renderProfileForm = () => (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="panel bg-slate-900 text-slate-100">
      <h3 className="flex items-center gap-2 font-bold"><BadgeCheck size={18} /> Vehicle Profile</h3>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <select
          aria-label="Vehicle type"
          className="field bg-slate-950 text-slate-100"
          value={profileForm.vehicle.type}
          onChange={(e) => setProfileForm((prev) => ({ ...prev, vehicle: { ...prev.vehicle, type: e.target.value } }))}
        >
          <option value="bike">Bike</option>
          <option value="auto">Auto</option>
          <option value="cab">Cab</option>
          <option value="suv">SUV</option>
        </select>
        <input
          aria-label="Vehicle model"
          className="field bg-slate-950 text-slate-100"
          value={profileForm.vehicle.model}
          onChange={(e) => setProfileForm((prev) => ({ ...prev, vehicle: { ...prev.vehicle, model: e.target.value } }))}
          placeholder="Vehicle model"
        />
        <input
          aria-label="Vehicle number"
          className="field bg-slate-950 text-slate-100"
          value={profileForm.vehicle.number}
          onChange={(e) => setProfileForm((prev) => ({ ...prev, vehicle: { ...prev.vehicle, number: e.target.value.toUpperCase() } }))}
          placeholder="Vehicle number"
        />
        <input
          aria-label="Driver license"
          className="field bg-slate-950 text-slate-100"
          value={profileForm.license}
          onChange={(e) => setProfileForm((prev) => ({ ...prev, license: e.target.value }))}
          placeholder="License number"
        />
        <input className="field bg-slate-950 text-slate-100" value={profileForm.phone} onChange={(e) => setProfileForm((prev) => ({ ...prev, phone: e.target.value }))} placeholder="Phone number" />
        <input className="field bg-slate-950 text-slate-100" value={profileForm.photoUrl} onChange={(e) => setProfileForm((prev) => ({ ...prev, photoUrl: e.target.value }))} placeholder="Driver photo URL" />
        <input className="field bg-slate-950 text-slate-100 md:col-span-2" value={profileForm.vehicleImageUrl} onChange={(e) => setProfileForm((prev) => ({ ...prev, vehicleImageUrl: e.target.value }))} placeholder="Vehicle image URL" />
      </div>
      <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg bg-slate-800 px-4 py-2 font-semibold">
        <Upload size={18} /> Upload license
        <input className="hidden" type="file" accept="image/*,.pdf" onChange={(e) => handleLicenseFile(e.target.files?.[0])} />
      </label>
      {profileForm.licenseFile?.name ? <p className="mt-1 text-xs text-slate-400">Selected: {profileForm.licenseFile.name}</p> : null}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button disabled={loading} className="btn-primary" onClick={saveProfile}>Submit Profile</button>
        <span className="text-sm">Status: <span className="font-bold capitalize">{profile?.status || "Not submitted"}</span></span>
      </div>
    </motion.div>
  );

  const StatCard = ({ label, value, icon: Icon }) => (
    <div className="panel bg-slate-900 text-slate-100">
      <Icon size={18} className="text-green-300" />
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-xl font-bold">{value}</p>
    </div>
  );

  const earningsChart = [
    { name: "Day", amount: earnings.daily },
    { name: "Week", amount: earnings.weekly },
    { name: "Month", amount: earnings.monthly },
    { name: "Total", amount: earnings.total }
  ];

  const renderContent = () => {
    if (activeMenu === "Ride Requests") {
      return renderRideList(activeRides, "No active trip requests. Keep availability on to receive rides.");
    }

    if (activeMenu === "Earnings") {
      return (
        <div className="grid gap-3">
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            <StatCard label="Daily" value={`Rs ${earnings.daily}`} icon={IndianRupee} />
            <StatCard label="Weekly" value={`Rs ${earnings.weekly}`} icon={IndianRupee} />
            <StatCard label="Monthly" value={`Rs ${earnings.monthly}`} icon={IndianRupee} />
            <StatCard label="Total" value={`Rs ${earnings.total}`} icon={IndianRupee} />
          </div>
          {renderRideList(completedRides, "No completed rides yet.")}
        </div>
      );
    }

    if (activeMenu === "Ride History") {
      return renderRideList(historicalRides, "No ride history yet.");
    }

    if (activeMenu === "Analytics") {
      return (
        <div className="grid gap-3 lg:grid-cols-[1fr_320px]">
          <div className="panel bg-white text-slate-950">
            <h3 className="mb-2 flex items-center gap-2 font-bold text-slate-950"><BarChart3 size={18} /> Earnings Trend</h3>
            <div className="min-h-0 h-64">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={earningsChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#cbd5e1" />
                  <XAxis dataKey="name" stroke="#0f172a" />
                  <YAxis stroke="#0f172a" />
                  <Tooltip {...chartTooltipProps} />
                  <Bar dataKey="amount" fill="#22c55e" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="grid gap-3">
            <div className="panel bg-white text-slate-950">
              <CheckCircle2 size={18} className="text-brand-700" />
              <p className="text-xs text-slate-600">Acceptance</p>
              <p className="text-xl font-bold">{acceptanceRate}%</p>
            </div>
            <div className="panel bg-white text-slate-950">
              <BadgeCheck size={18} className="text-brand-700" />
              <p className="text-xs text-slate-600">Completion</p>
              <p className="text-xl font-bold">{completionRate}%</p>
            </div>
            <div className="panel bg-white text-slate-950">
              <Bike size={18} className="text-brand-700" />
              <p className="text-xs text-slate-600">Completed rides</p>
              <p className="text-xl font-bold">{completedRides.length}</p>
            </div>
          </div>
        </div>
      );
    }

    if (activeMenu === "Vehicle Profile") return renderProfileForm();

    if (activeMenu === "Notifications") {
      return (
        <div className="panel bg-slate-900 text-slate-100">
          <h3 className="flex items-center gap-2 font-bold"><Bell size={18} /> Notifications</h3>
          <p className="mt-2 text-sm text-slate-300">Ride requests, approval updates, and trip changes appear in the header notification bell.</p>
        </div>
      );
    }

    if (activeMenu === "Settings") {
      return (
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="panel bg-slate-900 text-slate-100">
            <h3 className="flex items-center gap-2 font-bold"><Settings size={18} /> Availability</h3>
            <p className="mt-2 text-sm text-slate-300">Current status: <span className="font-bold">{profile?.isOnline ? "Online" : "Offline"}</span></p>
            <button disabled={loading} className="btn-primary mt-3" onClick={toggleOnline}>
              <Power size={18} /> {profile?.isOnline ? "Go Offline" : "Go Online"}
            </button>
          </div>
          <div className="panel bg-slate-900 text-slate-100">
            <h3 className="font-bold">Account</h3>
            <p className="mt-2 text-sm text-slate-300">{user?.name || "Driver"} - {user?.email || user?.phone || "No contact"}</p>
            <button className="btn-secondary mt-3" onClick={logout}>Logout</button>
          </div>
        </div>
      );
    }

    return (
      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatCard label="Active trips" value={activeRides.length} icon={Activity} />
          <StatCard label="Today" value={`Rs ${earnings.daily}`} icon={IndianRupee} />
          <StatCard label="Completed" value={completedRides.length} icon={CheckCircle2} />
          <StatCard label="Approval" value={profile?.status || "Pending"} icon={BadgeCheck} />
        </div>
        <div className="grid gap-3 lg:grid-cols-[360px_1fr]">
          {renderProfileForm()}
          <div>
            <div className="panel bg-slate-900 text-slate-100">
              <h3 className="mb-2 flex items-center gap-2 font-bold"><Activity size={18} /> Earnings Trend</h3>
              <div className="min-h-0 h-52">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                  <BarChart data={earningsChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                    <XAxis dataKey="name" stroke="#cbd5e1" />
                    <YAxis stroke="#cbd5e1" />
                    <Tooltip {...chartTooltipProps} />
                    <Bar dataKey="amount" fill="#22c55e" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <h3 className="my-3 flex items-center gap-2 text-lg font-bold"><Bike size={20} /> Active Requests</h3>
            {renderRideList(activeRides, "No active trip requests. Keep availability on to receive rides.")}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-950 px-3 pb-20 text-slate-100 md:rounded-t-3xl md:px-6 md:pb-8">
      <div className="mx-auto w-full max-w-7xl">
        <div className="mb-4 flex flex-col gap-2 pt-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-sm font-semibold text-green-300">Driver operations</p>
            <h2 className="text-2xl font-bold">{activeMenu}</h2>
            {message ? <p className="mt-1 text-sm text-green-300">{message}</p> : null}
          </div>
          <button disabled={loading} className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-4 py-2 font-bold disabled:cursor-not-allowed disabled:opacity-60 ${profile?.isOnline ? "bg-green-400 text-slate-950" : "bg-slate-800 text-slate-100"}`} onClick={toggleOnline}>
            <Power size={18} /> {profile?.isOnline ? "Online" : "Offline"}
          </button>
        </div>

        <div className="grid gap-3 xl:grid-cols-[250px_1fr]">
          <DashboardSidebar
            items={DRIVER_ITEMS}
            active={activeMenu}
            onSelect={setActiveMenu}
            user={user}
            logout={logout}
            open={sidebarOpen}
            onClose={() => setSidebarOpen(false)}
            dark
          />
          <main>
            {loading ? <div className="panel mb-3 h-16 animate-pulse bg-slate-900" /> : null}
            {renderContent()}
          </main>
        </div>

        <nav className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-3 border-t border-slate-800 bg-slate-950 p-2 text-slate-100 shadow md:hidden">
          <button className={`grid place-items-center text-xs font-semibold ${activeMenu === "Settings" ? "text-green-300" : ""}`} onClick={() => setActiveMenu("Settings")}><Power size={19} />Status</button>
          <button className={`grid place-items-center text-xs font-semibold ${activeMenu === "Ride Requests" ? "text-green-300" : ""}`} onClick={() => setActiveMenu("Ride Requests")}><MapPin size={19} />Trips</button>
          <button className={`grid place-items-center text-xs font-semibold ${activeMenu === "Earnings" ? "text-green-300" : ""}`} onClick={() => setActiveMenu("Earnings")}><IndianRupee size={19} />Earn</button>
        </nav>
      </div>
    </div>
  );
}
