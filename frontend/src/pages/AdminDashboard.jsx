import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Activity, Ban, Car, CreditCard, IndianRupee, MessageSquareWarning, Settings, ShieldCheck, Trash2, Users, Menu } from "lucide-react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import toast from "react-hot-toast";
import { apiRequest } from "../api";
import DashboardSidebar from "../components/DashboardSidebar";
import { getSocket } from "../socket";

const ADMIN_ITEMS = [
  { label: "Dashboard", icon: Activity },
  { label: "Users", icon: Users },
  { label: "Drivers", icon: Car },
  { label: "Analytics", icon: ShieldCheck },
  { label: "Live Rides", icon: Activity },
  { label: "Complaints", icon: MessageSquareWarning },
  { label: "Payments", icon: CreditCard },
  { label: "Settings", icon: Settings }
];

export default function AdminDashboard({ token, user, logout, sidebarOpen, setSidebarOpen }) {
  const [summary, setSummary] = useState(null);
  const [drivers, setDrivers] = useState([]);
  const [rides, setRides] = useState([]);
  const [complaints, setComplaints] = useState([]);
  const [users, setUsers] = useState([]);
  const [activeMenu, setActiveMenu] = useState("Dashboard");

  const load = async () => {
    if (!token) return;
    try {
      const [dashboard, driversRes, ridesRes, complaintsRes, usersRes] = await Promise.all([
        apiRequest("/admin/dashboard", { token }),
        apiRequest("/admin/drivers", { token }),
        apiRequest("/admin/rides", { token }),
        apiRequest("/admin/complaints", { token }),
        apiRequest("/admin/users", { token })
      ]);
      setSummary(dashboard);
      setDrivers(driversRes.drivers || []);
      setRides(ridesRes.rides || []);
      setComplaints(complaintsRes.complaints || []);
      setUsers(usersRes.users || []);
    } catch (e) {
      toast.error(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const socket = getSocket(token);
    if (!socket) return undefined;
    const refresh = () => load();
    const events = ["ride:requested", "ride:accepted", "ride:arrived", "ride:started", "ride:completed", "ride:cancelled", "driver:location", "driver:online", "driver:offline", "driver:approval"];
    events.forEach((event) => socket.on(event, refresh));
    return () => events.forEach((event) => socket.off(event, refresh));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateDriverStatus = async (driverProfileId, status) => {
    await apiRequest(`/admin/drivers/${driverProfileId}/status`, {
      method: "PATCH",
      token,
      body: { status }
    });
    toast.success(`Driver ${status}`);
    await load();
  };

  const blockUser = async (userId, isBlocked) => {
    await apiRequest(`/admin/users/${userId}/block`, { method: "PATCH", token, body: { isBlocked } });
    toast.success(isBlocked ? "User blocked" : "User unblocked");
    await load();
  };

  const deleteUser = async (userId) => {
    if (!window.confirm("Delete this user?")) return;
    await apiRequest(`/admin/users/${userId}`, { method: "DELETE", token });
    toast.success("User deleted");
    await load();
  };

  const stats = summary
    ? [
        ["Users", summary.users, Users],
        ["Drivers", summary.drivers, Car],
        ["Online", summary.activeDrivers, Activity],
        ["Pending", summary.pendingDrivers, ShieldCheck],
        ["Active rides", summary.activeRides, Activity],
        ["Completed", summary.completedRides, ShieldCheck],
        ["Cancel %", `${summary.cancellationRate}%`, Ban],
        ["Revenue", `Rs ${summary.revenue}`, IndianRupee]
      ]
    : [];

  const renderContent = () => {
    switch (activeMenu) {
      case "Dashboard":
        return (
          <>
            {summary ? (
              <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
                {stats.map(([label, value, Icon]) => (
                  <motion.div key={label} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="panel">
                    <Icon size={18} className="text-brand-700" />
                    <p className="text-xs text-slate-500">{label}</p>
                    <p className="text-xl font-bold">{value}</p>
                  </motion.div>
                ))}
              </div>
            ) : null}

            {summary?.rideChart?.length ? (
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <div className="panel">
                  <h3 className="mb-2 font-bold">Ride volume</h3>
                  <div className="min-h-0 h-60">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <AreaChart data={summary.rideChart}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" />
                        <YAxis />
                        <Tooltip />
                        <Area dataKey="rides" stroke="#15803d" fill="#bbf7d0" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div className="panel">
                  <h3 className="mb-2 font-bold">Revenue</h3>
                  <div className="min-h-0 h-60">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <BarChart data={summary.rideChart}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="revenue" fill="#16a34a" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            ) : null}
          </>
        );
      case "Users":
        return (
          <div className="panel">
            <h3 className="font-bold">Users</h3>
            {!users.length && <p className="text-sm text-slate-500">No users found.</p>}
            {users.map((u) => (
              <div key={u._id} className="flex flex-col gap-2 border-b border-dashed border-slate-300 py-2 md:flex-row md:items-center md:justify-between">
                <span className="text-sm">
                  {u.name || "Unknown"} - {u.email || u.phone || "No contact"} - {u.role} {u.isBlocked ? "(blocked)" : ""}
                </span>
                {u.role !== "admin" ? (
                  <div className="flex gap-2">
                    <button className="btn-secondary" onClick={() => blockUser(u._id, !u.isBlocked)}><Ban size={16} />{u.isBlocked ? "Unblock" : "Block"}</button>
                    <button className="btn-secondary" onClick={() => deleteUser(u._id)}><Trash2 size={16} />Delete</button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        );
      case "Drivers":
        return (
          <div className="panel">
            <h3 className="font-bold">Driver Approvals</h3>
            {!drivers.length && <p className="text-sm text-slate-500">No drivers waiting for approval.</p>}
            {drivers.map((d) => (
              <div key={d._id} className="flex flex-col gap-2 border-b border-dashed border-slate-300 py-2 md:flex-row md:items-center md:justify-between">
                <span className="text-sm">
                  {d.userId?.name || "Unknown"} - {d.phone || d.userId?.phone || "No phone"} - {d.vehicleDetails} ({d.status})
                </span>
                <div className="flex gap-2">
                  <button className="btn-primary" onClick={() => updateDriverStatus(d._id, "approved")}>Approve</button>
                  <button className="btn-secondary" onClick={() => updateDriverStatus(d._id, "rejected")}>Reject</button>
                </div>
              </div>
            ))}
          </div>
        );
      case "Analytics":
        return (
          <div className="panel">
            <h3 className="font-bold">Analytics</h3>
            {summary?.rideChart?.length ? (
              <div className="grid gap-3 lg:grid-cols-2">
                <div>
                  <h4 className="mb-2 font-bold">Ride volume</h4>
                  <div className="min-h-0 h-60">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <AreaChart data={summary.rideChart}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" />
                        <YAxis />
                        <Tooltip />
                        <Area dataKey="rides" stroke="#15803d" fill="#bbf7d0" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <div>
                  <h4 className="mb-2 font-bold">Revenue</h4>
                  <div className="min-h-0 h-60">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                      <BarChart data={summary.rideChart}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="date" />
                        <YAxis />
                        <Tooltip />
                        <Bar dataKey="revenue" fill="#16a34a" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            ) : <p className="text-sm text-slate-500">No analytics data available.</p>}
          </div>
        );
      case "Live Rides":
        return (
          <div className="panel">
            <h3 className="font-bold">Live Ride Monitoring</h3>
            {!rides.length && <p className="text-sm text-slate-500">No rides found.</p>}
            {rides.slice(0, 30).map((r) => (
              <p key={r._id} className="border-b border-dashed border-slate-200 py-2 text-sm">
                {r.userId?.phone || r.userId?.name || "customer"} to {r.driverId?.phone || r.driverId?.name || "unassigned"} | {r.pickupLocation} to {r.dropLocation} | {r.status}
              </p>
            ))}
          </div>
        );
      case "Complaints":
        return (
          <div className="panel">
            <h3 className="font-bold">Complaints</h3>
            {!complaints.length && <p className="text-sm text-slate-500">No complaints at the moment.</p>}
            {complaints.map((c) => (
              <p key={c._id} className="border-b border-dashed border-slate-200 py-2 text-sm">
                {c.userId?.phone || c.userId?.name}: {c.complaint}
              </p>
            ))}
          </div>
        );
      case "Payments":
        return (
          <div className="panel">
            <h3 className="font-bold">Payments</h3>
            <p className="text-sm text-slate-500">Payment analytics coming soon.</p>
            {summary ? <p>Total Revenue: Rs {summary.revenue}</p> : null}
          </div>
        );
      case "Settings":
        return (
          <div className="panel">
            <h3 className="font-bold">Settings</h3>
            <p className="text-sm text-slate-500">Admin settings coming soon.</p>
          </div>
        );
      default:
        return <div className="panel">Select a menu item</div>;
    }
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-3 pb-8">
      <div className="mb-4 flex items-center gap-2">
        <button className="xl:hidden grid h-10 w-10 place-items-center rounded-xl bg-slate-100 text-slate-700" onClick={() => setSidebarOpen(true)}>
          <Menu size={18} />
        </button>
        <div>
          <p className="text-sm font-semibold text-brand-700">Control center</p>
          <h2 className="text-2xl font-bold">{activeMenu}</h2>
        </div>
      </div>
      <div className="grid gap-3 xl:grid-cols-[250px_1fr]">
        <DashboardSidebar
          items={ADMIN_ITEMS}
          active={activeMenu}
          onSelect={setActiveMenu}
          user={user}
          logout={logout}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
        />
        <div>
          {renderContent()}
        </div>
      </div>
    </div>
  );
}
