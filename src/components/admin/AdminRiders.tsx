// Flat zero-dabba Admin Riders & Deliveries (Pages 24-26) with Login Credentials & Collect Cash Bottom Sheets
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  MapPin,
  Navigation,
  Package,
  Pencil,
  Phone,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Truck,
  UserCheck,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { ApiError } from '../../lib/apiService';
import {
  createRiderAccount,
  deleteRiderProfile,
  fetchAdminRiderSettlements,
  settleRiderCash,
  updateRiderAccount,
} from '../../lib/adminApi';
import type { Order, Rider, RiderCashSettlement } from '../../types';
import { buildGoogleMapsUrl, getTodayDateKey, splitHouseAndLandmark } from '../../utils/calculations';
import { compressImageUpload } from '../../utils/imageCompress';
import { formatRs, formatShortDate } from '../../utils/labels';
import { FlatBottomSheet } from '../ui/FlatBottomSheet';

interface AdminRidersProps {
  riders: Rider[];
  orders?: Order[];
  refreshNonce?: number;
  onRefresh: () => Promise<void>;
  onOpenOrders?: () => void;
}

const USERNAME_REGEX = /^[a-z0-9_.-]{3,50}$/;
const VEHICLE_TYPES = ['Motorcycle (Bike)', 'Loader Rickshaw', 'Bicycle / E-Bike'];
const DELIVERY_ZONES = [
  'Arifwala Central',
  'Scheme No. 2',
  'Mandi Road / Bypass',
  'All Arifwala',
];
const RECEIVED_BY_OPTIONS = ['Admin (You)', 'Cashier / Store Manager'];

type RiderFilterTab = 'all' | 'active' | 'cash_holding';

function generateRiderCredentials(fullName: string): { username: string; password: string } {
  const base =
    fullName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 14) || 'rider';
  const suffix = String(Math.floor(100 + Math.random() * 900));
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let pwd = 'Tk';
  for (let i = 0; i < 6; i++) {
    pwd += chars[Math.floor(Math.random() * chars.length)];
  }
  return { username: `rider_${base}_${suffix}`.slice(0, 32), password: pwd };
}

export const AdminRiders: React.FC<AdminRidersProps> = ({
  riders,
  orders = [],
  refreshNonce = 0,
  onRefresh,
  onOpenOrders,
}) => {
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<RiderFilterTab>('all');

  // Add New Rider Bottom Sheet (Page 25)
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [cnic, setCnic] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showCreatePwd, setShowCreatePwd] = useState(false);
  const [vehicleType, setVehicleType] = useState('Motorcycle (Bike)');
  const [vehiclePlate, setVehiclePlate] = useState('');
  const [zone, setZone] = useState('Arifwala Central');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [cnicPhoto, setCnicPhoto] = useState('');
  const [cnicChip, setCnicChip] = useState('');
  const [licenseChip, setLicenseChip] = useState('');
  const [optimizingPhoto, setOptimizingPhoto] = useState<'cnic' | 'license' | null>(null);
  const [licensePhoto, setLicensePhoto] = useState('');
  const [creating, setCreating] = useState(false);

  // Edit Rider Bottom Sheet
  const [editingRider, setEditingRider] = useState<Rider | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCnic, setEditCnic] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editVehicleType, setEditVehicleType] = useState('Motorcycle (Bike)');
  const [editVehiclePlate, setEditVehiclePlate] = useState('');
  const [editZone, setEditZone] = useState('Arifwala Central');
  const [editEmergencyContact, setEditEmergencyContact] = useState('');
  const [showEditPwd, setShowEditPwd] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  // Track Live Bottom Sheet (Page 24)
  const [trackRider, setTrackRider] = useState<Rider | null>(null);

  // Collect Cash Bottom Sheet (Page 26)
  const [collectRider, setCollectRider] = useState<Rider | null>(null);
  const [collectMode, setCollectMode] = useState<'full' | 'partial'>('full');
  const [collectAmount, setCollectAmount] = useState('');
  const [collectReceivedIn, setCollectReceivedIn] = useState<'cash' | 'bank'>('cash');
  const [collectReceivedBy, setCollectReceivedBy] = useState('Admin (You)');
  const [collectNote, setCollectNote] = useState('');
  const [collectingCash, setCollectingCash] = useState(false);

  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [unsettledByRider, setUnsettledByRider] = useState<
    Record<string, { unsettledCashTotal: number; orderCount: number }>
  >({});
  const [settlementHistory, setSettlementHistory] = useState<RiderCashSettlement[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadSettlements = useCallback(async () => {
    try {
      const data = await fetchAdminRiderSettlements();
      const map: Record<string, { unsettledCashTotal: number; orderCount: number }> = {};
      for (const row of data.unsettledByRider || []) {
        map[row.riderId] = {
          unsettledCashTotal: row.unsettledCashTotal,
          orderCount: row.orderCount,
        };
      }
      setUnsettledByRider(map);
      setSettlementHistory(data.settlements || []);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : 'Could not load rider cash settlements.'
      );
    }
  }, []);

  useEffect(() => {
    void loadSettlements();
  }, [loadSettlements, riders.length, refreshNonce]);

  const todayKey = useMemo(() => getTodayDateKey(), []);

  const transitOrdersByRider = useMemo(() => {
    const map: Record<string, Order[]> = {};
    for (const o of orders) {
      if (o.riderId && (o.status === 'pending' || o.status === 'confirmed')) {
        if (!map[o.riderId]) map[o.riderId] = [];
        map[o.riderId].push(o);
      }
    }
    return map;
  }, [orders]);

  const transitCountByRider = useMemo(() => {
    const map: Record<string, number> = {};
    for (const [uid, list] of Object.entries(transitOrdersByRider)) {
      map[uid] = list.length;
    }
    return map;
  }, [transitOrdersByRider]);

  const deliveredTodayByRider = useMemo(() => {
    const map: Record<string, number> = {};
    for (const o of orders) {
      if (o.status === 'delivered' && o.riderId && (o.dateKey === todayKey || o.deliveryDate === todayKey)) {
        map[o.riderId] = (map[o.riderId] || 0) + 1;
      }
    }
    return map;
  }, [orders, todayKey]);

  const deliveredTodayTotal = useMemo(
    () =>
      orders.filter(
        (o) => o.status === 'delivered' && (o.dateKey === todayKey || o.deliveryDate === todayKey)
      ).length,
    [orders, todayKey]
  );

  const activeRidersCount = useMemo(() => riders.filter((r) => r.active).length, [riders]);
  const cashHoldingRidersCount = useMemo(
    () => riders.filter((r) => (unsettledByRider[r.uid]?.unsettledCashTotal || 0) > 0).length,
    [riders, unsettledByRider]
  );
  const totalOrdersInTransit = useMemo(
    () => Object.values(transitCountByRider).reduce((s, n) => s + n, 0),
    [transitCountByRider]
  );
  const totalCodWithRiders = useMemo(
    () =>
      Object.values(unsettledByRider).reduce(
        (s, row) => s + Math.max(0, row.unsettledCashTotal),
        0
      ),
    [unsettledByRider]
  );

  const filteredRiders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return riders.filter((r) => {
      if (filterTab === 'active' && !r.active) return false;
      if (filterTab === 'cash_holding' && (unsettledByRider[r.uid]?.unsettledCashTotal || 0) <= 0) {
        return false;
      }
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        (r.username || '').toLowerCase().includes(q) ||
        (r.zone || '').toLowerCase().includes(q)
      );
    });
  }, [riders, search, filterTab, unsettledByRider]);

  const openCollectSheet = (rider: Rider) => {
    const pending = unsettledByRider[rider.uid]?.unsettledCashTotal || 0;
    setCollectRider(rider);
    setCollectMode('full');
    setCollectAmount(String(pending));
    setCollectReceivedIn('cash');
    setCollectReceivedBy('Admin (You)');
    setCollectNote('');
    setErrorMsg(null);
  };

  const handleConfirmCollectCash = async () => {
    if (!collectRider) return;
    const pending = unsettledByRider[collectRider.uid]?.unsettledCashTotal || 0;
    const amt = collectMode === 'full' ? pending : Math.round(Number(collectAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      setErrorMsg('Enter a valid amount to collect.');
      return;
    }
    setCollectingCash(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await settleRiderCash(collectRider.uid, {
        amount: amt,
        receivedIn: collectReceivedIn,
        receivedBy: collectReceivedBy.trim() || 'Admin',
        note: collectNote.trim(),
      });
      setCollectRider(null);
      setSuccessMsg(
        `Collected ${formatRs(res.settlement.amount)} from ${collectRider.name} (${
          collectReceivedIn === 'bank' ? 'Business Bank' : 'Cash Galla'
        }).`
      );
      await loadSettlements();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to settle rider cash.');
    } finally {
      setCollectingCash(false);
    }
  };

  const handlePhotoPick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'cnic' | 'license'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setOptimizingPhoto(target);
    setErrorMsg(null);
    try {
      const result = await compressImageUpload(file, 'document');
      if (result.isImage && result.dataUrl) {
        if (target === 'cnic') {
          setCnicPhoto(result.dataUrl);
          setCnicChip(result.summaryLabel);
        } else {
          setLicensePhoto(result.dataUrl);
          setLicenseChip(result.summaryLabel);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not process photo. Try another image.');
    } finally {
      setOptimizingPhoto(null);
    }
  };

  const handleCreateRider = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanUsername = username.trim().toLowerCase();
    if (!name.trim() || !phone.trim()) {
      setErrorMsg('Rider full name and mobile phone are required.');
      return;
    }
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setErrorMsg('Login username must be 3–50 characters (letters, numbers, _, ., -).');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Login password must be at least 8 characters.');
      return;
    }

    setCreating(true);
    try {
      await createRiderAccount({
        name: name.trim(),
        phone: phone.trim(),
        username: cleanUsername,
        password,
        cnic: cnic.trim(),
        vehicleType,
        vehiclePlate: vehiclePlate.trim(),
        zone,
        emergencyContact: emergencyContact.trim(),
        cnicPhoto,
        licensePhoto,
      });
      setName('');
      setPhone('');
      setCnic('');
      setUsername('');
      setPassword('');
      setVehiclePlate('');
      setEmergencyContact('');
      setCnicPhoto('');
      setLicensePhoto('');
      setShowAddSheet(false);
      setSuccessMsg(`Rider "${cleanUsername}" added to fleet.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Could not create rider account.');
    } finally {
      setCreating(false);
    }
  };

  const startEdit = (rider: Rider) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setEditingRider(rider);
    setEditName(rider.name);
    setEditPhone(rider.phone);
    setEditCnic(rider.cnic || '');
    setEditUsername(rider.username || '');
    setEditPassword('');
    setEditVehicleType(rider.vehicleType || 'Motorcycle (Bike)');
    setEditVehiclePlate(rider.vehiclePlate || '');
    setEditZone(rider.zone || 'Arifwala Central');
    setEditEmergencyContact(rider.emergencyContact || '');
    setShowEditPwd(false);
  };

  const handleSaveEdit = async () => {
    if (!editingRider) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanUsername = editUsername.trim().toLowerCase();
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setErrorMsg('Please enter a valid username (3–50 letters, numbers, _, ., -).');
      return;
    }
    if (editPassword && editPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters.');
      return;
    }

    setSavingEdit(true);
    try {
      await updateRiderAccount(editingRider.uid, {
        name: editName.trim(),
        phone: editPhone.trim(),
        username: cleanUsername,
        cnic: editCnic.trim(),
        vehicleType: editVehicleType,
        vehiclePlate: editVehiclePlate.trim(),
        zone: editZone,
        emergencyContact: editEmergencyContact.trim(),
        ...(editPassword ? { password: editPassword } : {}),
      });
      setEditingRider(null);
      setEditPassword('');
      setSuccessMsg('Rider details updated successfully.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Could not update rider.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (rider: Rider) => {
    setBusyUid(rider.uid);
    setErrorMsg(null);
    try {
      await updateRiderAccount(rider.uid, { active: !rider.active });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to update rider status.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleConfirmDelete = async (rider: Rider) => {
    setBusyUid(rider.uid);
    setErrorMsg(null);
    try {
      await deleteRiderProfile(rider.uid);
      setConfirmDeleteUid(null);
      if (editingRider?.uid === rider.uid) setEditingRider(null);
      setSuccessMsg(`Rider "${rider.name}" removed.`);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to delete rider.');
    } finally {
      setBusyUid(null);
    }
  };

  const collectPendingTotal = collectRider
    ? unsettledByRider[collectRider.uid]?.unsettledCashTotal || 0
    : 0;

  return (
    <div className="bg-[#F8F6F0] pb-12">
      {/* Flat Header + Add New Rider CTA */}
      <div className="flex items-end justify-between gap-2 pt-3 pb-3 border-b border-[#E4DFD3]">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#2E7D32]">
            Tokra Admin
          </p>
          <h2 className="text-[20px] sm:text-2xl font-extrabold text-[#1E2420] mt-0.5 truncate">
            Riders &amp; Deliveries
          </h2>
        </div>

        <button
          type="button"
          onClick={() => {
            setErrorMsg(null);
            setShowAddSheet(true);
          }}
          className="min-h-[36px] px-3.5 sm:px-4 rounded-full bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0] text-xs sm:text-sm font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
        >
          <Plus className="w-4 h-4 shrink-0" />
          <span>Add Rider</span>
        </button>
      </div>

      {/* 3-Column Flat Hairline KPI Strip (Page 24) */}
      <div className="tokra-kpi-in grid grid-cols-3 divide-x divide-[#E4DFD3] border-b border-[#E4DFD3]">
        <div className="pr-2 sm:pr-5 py-3.5 min-w-0">
          <p className="kpi-label">Active Riders</p>
          <p className="mt-1 kpi-value text-[#1E2420]">{activeRidersCount} Online</p>
          <p className="mt-0.5 text-[10px] text-[#5B635D] tabular-nums truncate">
            {riders.length} registered
          </p>
        </div>
        <div className="px-2.5 sm:px-5 py-3.5 min-w-0">
          <p className="kpi-label">In Transit</p>
          <p className="mt-1 kpi-value text-[#1E2420]">{totalOrdersInTransit} Orders</p>
          <p className="mt-0.5 text-[10px] text-[#5B635D] tabular-nums truncate">
            {deliveredTodayTotal} delivered today
          </p>
        </div>
        <div className="pl-2.5 sm:pl-5 py-3.5 min-w-0">
          <p className="kpi-label">COD w/ Riders</p>
          <p className="mt-1 kpi-value text-[#2E7D32]">{formatRs(totalCodWithRiders)}</p>
          <p className="mt-0.5 text-[10px] text-[#2E7D32] font-medium truncate">
            {totalCodWithRiders > 0 ? 'Pending handover' : 'All settled'}
          </p>
        </div>
      </div>

      {/* Feedback Alerts */}
      {errorMsg && (
        <div
          role="alert"
          className="tokra-toast-in mt-3 border-l-2 border-[#A63A3A] pl-3 py-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#A63A3A]"
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} aria-label="Dismiss error">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {successMsg && (
        <div
          role="status"
          className="tokra-toast-in mt-3 border-l-2 border-[#2E7D32] pl-3 py-1.5 flex items-center justify-between gap-2 text-xs font-semibold text-[#2E7D32]"
        >
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg(null)} aria-label="Dismiss status">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Underline Filter Tabs */}
      <div className="pt-3 space-y-3 border-b border-[#E4DFD3]">
        <div className="flex items-center border-b border-[#E4DFD3] pb-1">
          <Search className="w-4 h-4 text-[#5B635D] shrink-0 me-2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search rider name, phone, username, or zone..."
            className="w-full py-1.5 bg-transparent text-sm text-[#1E2420] placeholder:text-[#5B635D] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-5 overflow-x-auto whitespace-nowrap no-scrollbar -mx-1 px-1">
          {(
            [
              { id: 'all', label: `All (${riders.length})` },
              { id: 'active', label: `Active (${activeRidersCount})` },
              { id: 'cash_holding', label: `Cash Holding (${cashHoldingRidersCount})` },
            ] as { id: RiderFilterTab; label: string }[]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilterTab(t.id)}
              className={`shrink-0 pb-2.5 text-xs sm:text-sm font-bold whitespace-nowrap border-b-2 transition ${
                filterTab === t.id
                  ? 'border-[#2E7D32] text-[#2E7D32]'
                  : 'border-transparent text-[#5B635D] hover:text-[#1E2420]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Borderless Hairline Rider Fleet Rows */}
      {filteredRiders.length === 0 ? (
        <div className="py-10 text-center text-sm text-[#5B635D]">
          No riders match this filter.
        </div>
      ) : (
        <div
          key={filterTab}
          className="tokra-tab-panel divide-y divide-[#E4DFD3] lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0"
        >
          {filteredRiders.map((r) => {
            const isBusy = busyUid === r.uid;
            const unsettled = unsettledByRider[r.uid];
            const codBal = unsettled?.unsettledCashTotal || 0;
            const transit = transitCountByRider[r.uid] || 0;
            return (
              <article key={r.uid} className="py-4 space-y-3 bg-[#F8F6F0] lg:border-b lg:border-[#E4DFD3]">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm sm:text-base font-bold text-[#1E2420] truncate">
                        {r.name}
                      </h3>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.active
                            ? 'bg-[#EBF2EC] text-[#2E7D32]'
                            : 'bg-[#F1EDE4] text-[#5B635D]'
                        }`}
                      >
                        {r.active ? 'Active' : 'Disabled'}
                      </span>
                      {transit > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F1EDE4] text-[#1E2420] text-[10px] font-bold">
                          <Truck className="w-3 h-3" />
                          {transit} in transit
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5B635D] mt-0.5 tabular-nums truncate">
                      @{r.username} · {r.phone}
                      {r.zone ? ` · ${r.zone}` : ''}
                    </p>
                    {(r.vehicleType || r.vehiclePlate) && (
                      <p className="text-[11px] text-[#5B635D] mt-0.5 truncate">
                        {[r.vehicleType, r.vehiclePlate].filter(Boolean).join(' · ')}
                      </p>
                    )}
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm sm:text-base font-extrabold tabular-nums whitespace-nowrap ${
                        codBal > 0 ? 'text-[#A63A3A]' : 'text-[#2E7D32]'
                      }`}
                    >
                      {formatRs(codBal)}
                    </p>
                    <p className="text-[10px] font-semibold text-[#5B635D] whitespace-nowrap">
                      {codBal > 0
                        ? `COD (${unsettled?.orderCount || 0})`
                        : 'Settled'}
                    </p>
                  </div>
                </div>

                {/* Page 24 Compact Single-Line Action Row (Max 1 Primary CTA) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={isBusy || codBal <= 0}
                    onClick={() => openCollectSheet(r)}
                    className={`min-h-[30px] px-2.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 transition ${
                      codBal > 0
                        ? 'bg-[#2E7D32] hover:bg-[#256628] text-[#F8F6F0]'
                        : 'border border-[#E4DFD3] text-[#5B635D] cursor-not-allowed'
                    }`}
                  >
                    <Wallet className="w-3 h-3 shrink-0" />
                    <span>Collect Cash</span>
                  </button>

                  {onOpenOrders && (
                    <button
                      type="button"
                      onClick={onOpenOrders}
                      className="min-h-[30px] px-2.5 py-1 rounded-full border border-[#E4DFD3] hover:border-[#2E7D32] text-[#5B635D] hover:text-[#2E7D32] text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1"
                    >
                      <Package className="w-3 h-3 text-[#2E7D32] shrink-0" />
                      <span>{transit > 0 ? `Assign (${transit})` : 'Assign Orders'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setTrackRider(r)}
                    className={`min-h-[30px] px-2.5 py-1 rounded-full border text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 transition ${
                      r.active
                        ? 'border-[#E4DFD3] hover:border-[#1E2420] text-[#1E2420]'
                        : 'border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    <Navigation className="w-3 h-3 shrink-0" />
                    <span>Track Live</span>
                  </button>

                  {r.phone && (
                    <a
                      href={`tel:${r.phone.replace(/[^\d+]/g, '')}`}
                      className="min-h-[30px] px-2.5 py-1 rounded-full border border-[#E4DFD3] hover:border-[#CFC8B8] text-[#5B635D] text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1"
                    >
                      <Phone className="w-3 h-3 text-[#2E7D32] shrink-0" />
                      <span>Call</span>
                    </a>
                  )}

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => startEdit(r)}
                    className="min-h-[30px] px-2.5 py-1 rounded-full border border-[#E4DFD3] hover:border-[#CFC8B8] text-[#5B635D] text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3 text-[#5B635D] shrink-0" />
                    <span>Edit</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleActive(r)}
                    className="min-h-[30px] px-2.5 py-1 rounded-full border border-[#E4DFD3] hover:border-[#CFC8B8] text-[#5B635D] text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1"
                  >
                    {r.active ? (
                      <>
                        <UserX className="w-3 h-3 text-[#1E2420] shrink-0" />
                        <span>Disable</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3 h-3 text-[#2E7D32] shrink-0" />
                        <span>Enable</span>
                      </>
                    )}
                  </button>

                  {confirmDeleteUid === r.uid ? (
                    <div className="inline-flex items-center gap-1 ms-auto">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleConfirmDelete(r)}
                        className="min-h-[30px] px-2.5 py-1 rounded-full bg-[#A63A3A] text-[#F8F6F0] text-xs font-bold whitespace-nowrap"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteUid(null)}
                        className="min-h-[30px] px-2.5 py-1 rounded-full border border-[#E4DFD3] text-xs font-semibold text-[#5B635D]"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteUid(r.uid)}
                      aria-label={`Delete rider ${r.name}`}
                      className="min-h-[30px] px-2 py-1 rounded-full text-[#A63A3A] hover:bg-[#F9EFEF] text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1 ms-auto"
                    >
                      <Trash2 className="w-3 h-3 shrink-0" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Recent Cash Settlements History */}
      {settlementHistory.length > 0 && (
        <section className="mt-4 border-t border-[#E4DFD3] pt-5 space-y-2">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E4DFD3]">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#5B635D]">
              Recent Cash Settlements
            </h3>
            <span className="text-xs font-semibold text-[#5B635D] tabular-nums">
              {settlementHistory.length} recorded
            </span>
          </div>
          <div className="divide-y divide-[#E4DFD3]">
            {settlementHistory.slice(0, 15).map((s) => (
              <div key={s.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-[#1E2420] truncate">
                    {s.riderName || 'Rider'}
                    <span className="font-normal text-[#5B635D] ms-1.5">
                      · {s.orderIds.length} {s.orderIds.length === 1 ? 'order' : 'orders'}
                    </span>
                  </p>
                  <p className="text-[11px] text-[#5B635D]">
                    {formatShortDate(s.dateKey)}
                    {s.note ? ` · ${s.note}` : ''}
                  </p>
                </div>
                <span className="font-extrabold text-[#2E7D32] tabular-nums shrink-0">
                  {formatRs(s.amount)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Page 25: Add New Rider Flat Bottom Sheet (WITH LOGIN CREDENTIALS) */}
      <FlatBottomSheet
        open={showAddSheet}
        title="Add New Rider"
        subtitle="Creates rider profile & app login credentials immediately"
        onClose={() => setShowAddSheet(false)}
        onSubmit={handleCreateRider}
        submitLabel={optimizingPhoto ? 'Optimizing photo...' : '+ Add Rider to Fleet'}
        saving={creating || Boolean(optimizingPhoto)}
      >
        <div className="space-y-5">
          <div className="space-y-4">
            <div>
              <label
                htmlFor="rider-name"
                className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
              >
                Full Name *
              </label>
              <input
                id="rider-name"
                type="text"
                required
                placeholder="e.g. Ali Ahmad"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="flat-input"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="rider-phone"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
                >
                  Mobile Phone *
                </label>
                <input
                  id="rider-phone"
                  type="tel"
                  required
                  placeholder="03001234567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="flat-input tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="rider-cnic"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
                >
                  CNIC Number
                </label>
                <input
                  id="rider-cnic"
                  type="text"
                  placeholder="36401-1234567-1"
                  value={cnic}
                  onChange={(e) => setCnic(e.target.value)}
                  className="flat-input tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* RIDER APP LOGIN CREDENTIALS (Page 25) */}
          <div className="border-t border-b border-[#E4DFD3] py-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold uppercase tracking-wider text-[#2E7D32]">
                Rider App Login Credentials
              </p>
              <button
                type="button"
                onClick={() => {
                  const gen = generateRiderCredentials(name);
                  setUsername(gen.username);
                  setPassword(gen.password);
                  setShowCreatePwd(true);
                }}
                className="inline-flex items-center gap-1 rounded-full bg-[#EBF2EC] hover:bg-[#EBF2EC] px-3 py-1 text-[11px] font-bold text-[#2E7D32]"
              >
                <Sparkles className="w-3 h-3" />
                <span>Auto-generate</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="rider-username"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
                >
                  Login Username *
                </label>
                <input
                  id="rider-username"
                  type="text"
                  required
                  autoComplete="off"
                  placeholder="e.g. rider_ali"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="flat-input"
                />
              </div>
              <div>
                <label
                  htmlFor="rider-password"
                  className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1"
                >
                  Login Password *
                </label>
                <div className="relative">
                  <input
                    id="rider-password"
                    type={showCreatePwd ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Min 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flat-input pe-9"
                  />
                  <button
                    type="button"
                    aria-label={showCreatePwd ? 'Hide rider password' : 'Show rider password'}
                    onClick={() => setShowCreatePwd((v) => !v)}
                    className="absolute inset-y-0 end-0 px-2 flex items-center text-[#5B635D] hover:text-[#1E2420]"
                  >
                    {showCreatePwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Vehicle & Zone */}
          <div className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-2">
                Vehicle Type
              </label>
              <div className="flex flex-wrap gap-2">
                {VEHICLE_TYPES.map((vt) => (
                  <button
                    key={vt}
                    type="button"
                    onClick={() => setVehicleType(vt)}
                    className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                      vehicleType === vt
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {vt}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Vehicle Registration / Plate No
                </label>
                <input
                  type="text"
                  placeholder="e.g. AWL-4521"
                  value={vehiclePlate}
                  onChange={(e) => setVehiclePlate(e.target.value)}
                  className="flat-input"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Emergency Contact
                </label>
                <input
                  type="tel"
                  placeholder="03009876543"
                  value={emergencyContact}
                  onChange={(e) => setEmergencyContact(e.target.value)}
                  className="flat-input tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-2">
                Assigned Delivery Area / Zone
              </label>
              <div className="flex flex-wrap gap-2">
                {DELIVERY_ZONES.map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZone(z)}
                    className={`min-h-[32px] rounded-full px-3 py-1 text-xs font-semibold transition ${
                      zone === z
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {z}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className={`inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#E4DFD3] px-3 py-1.5 text-xs font-semibold text-[#2E7D32] cursor-pointer hover:bg-[#EBF2EC]/40 ${optimizingPhoto === 'cnic' ? 'opacity-60 pointer-events-none' : ''}`}>
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {optimizingPhoto === 'cnic'
                    ? 'Optimizing photo...'
                    : cnicPhoto
                    ? 'CNIC Photo Added ✓'
                    : 'CNIC Photo (Optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={Boolean(optimizingPhoto)}
                  onChange={(e) => void handlePhotoPick(e, 'cnic')}
                  className="hidden"
                />
              </label>
              {cnicChip && optimizingPhoto !== 'cnic' && (
                <span
                  data-testid="image-compress-chip"
                  className="inline-flex items-center rounded-full bg-[#EBF2EC] border border-[#2E7D32]/25 px-2 py-0.5 text-[10.5px] font-semibold text-[#2E7D32] tabular-nums"
                >
                  {cnicChip}
                </span>
              )}
              <label className={`inline-flex items-center gap-1.5 rounded-full border border-dashed border-[#E4DFD3] px-3 py-1.5 text-xs font-semibold text-[#2E7D32] cursor-pointer hover:bg-[#EBF2EC]/40 ${optimizingPhoto === 'license' ? 'opacity-60 pointer-events-none' : ''}`}>
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {optimizingPhoto === 'license'
                    ? 'Optimizing photo...'
                    : licensePhoto
                    ? 'License Photo Added ✓'
                    : 'License Photo (Optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={Boolean(optimizingPhoto)}
                  onChange={(e) => void handlePhotoPick(e, 'license')}
                  className="hidden"
                />
              </label>
              {licenseChip && optimizingPhoto !== 'license' && (
                <span
                  data-testid="image-compress-chip"
                  className="inline-flex items-center rounded-full bg-[#EBF2EC] border border-[#2E7D32]/25 px-2 py-0.5 text-[10.5px] font-semibold text-[#2E7D32] tabular-nums"
                >
                  {licenseChip}
                </span>
              )}
            </div>
          </div>
        </div>
      </FlatBottomSheet>

      {/* Edit Rider Flat Bottom Sheet */}
      <FlatBottomSheet
        open={Boolean(editingRider)}
        title={`Edit Rider · ${editingRider?.name ?? ''}`}
        onClose={() => setEditingRider(null)}
        onSubmit={handleSaveEdit}
        submitLabel="Save Changes"
        saving={savingEdit}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Mobile Phone *
              </label>
              <input
                type="tel"
                required
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="flat-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Login Username *
              </label>
              <input
                type="text"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                New Password (Optional)
              </label>
              <div className="relative">
                <input
                  type={showEditPwd ? 'text' : 'password'}
                  minLength={8}
                  placeholder="Leave blank to keep current (min 8 chars)"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  className="flat-input pe-9"
                />
                <button
                  type="button"
                  aria-label={showEditPwd ? 'Hide new password' : 'Show new password'}
                  onClick={() => setShowEditPwd((v) => !v)}
                  className="absolute inset-y-0 end-0 px-2 flex items-center text-[#5B635D]"
                >
                  {showEditPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                CNIC Number
              </label>
              <input
                type="text"
                value={editCnic}
                onChange={(e) => setEditCnic(e.target.value)}
                className="flat-input tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Vehicle Plate No
              </label>
              <input
                type="text"
                value={editVehiclePlate}
                onChange={(e) => setEditVehiclePlate(e.target.value)}
                className="flat-input"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Assigned Zone
              </label>
              <select
                value={editZone}
                onChange={(e) => setEditZone(e.target.value)}
                className="flat-input"
              >
                {DELIVERY_ZONES.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                Emergency Contact
              </label>
              <input
                type="tel"
                value={editEmergencyContact}
                onChange={(e) => setEditEmergencyContact(e.target.value)}
                className="flat-input tabular-nums"
              />
            </div>
          </div>
        </div>
      </FlatBottomSheet>

      {/* Page 24: Track Live Rider & Active Deliveries Sheet */}
      <FlatBottomSheet
        open={Boolean(trackRider)}
        title={trackRider ? `Track Live · ${trackRider.name}` : 'Track Live'}
        subtitle={
          trackRider
            ? `${trackRider.active ? 'Online' : 'Offline / Off Duty'} · ${
                trackRider.zone || 'Arifwala'
              }${trackRider.vehiclePlate ? ` · ${trackRider.vehiclePlate}` : ''}`
            : undefined
        }
        onClose={() => setTrackRider(null)}
        hideFooter
      >
        {trackRider && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E4DFD3] text-xs">
              <div>
                <p className="font-bold text-[#1E2420]">
                  {trackRider.vehicleType || 'Delivery Rider'}
                </p>
                <p className="text-[#5B635D] tabular-nums">{trackRider.phone}</p>
              </div>
              {trackRider.phone && (
                <a
                  href={`tel:${trackRider.phone.replace(/[^\d+]/g, '')}`}
                  className="min-h-[34px] px-3.5 rounded-full bg-[#EBF2EC] text-[#2E7D32] font-bold inline-flex items-center gap-1.5"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Call Rider</span>
                </a>
              )}
            </div>

            {(transitOrdersByRider[trackRider.uid] || []).length === 0 ? (
              <div className="py-8 text-center space-y-1.5">
                <MapPin className="w-7 h-7 text-[#5B635D] mx-auto" />
                <p className="text-sm font-bold text-[#1E2420]">No active deliveries in transit</p>
                <p className="text-xs text-[#5B635D]">
                  GPS drop-off pins appear here when orders are assigned to {trackRider.name}.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E4DFD3]">
                {(transitOrdersByRider[trackRider.uid] || []).map((ord) => {
                  const { houseAddress, landmark } = splitHouseAndLandmark(ord.houseNo);
                  const mapUrl =
                    ord.lat != null && ord.lng != null
                      ? buildGoogleMapsUrl(ord.lat, ord.lng)
                      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          `${houseAddress || 'Arifwala'}, Arifwala, Pakistan`
                        )}`;
                  return (
                    <div key={ord.id} className="py-3 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-extrabold text-[#1E2420]">
                          #{ord.orderNumber}
                        </span>
                        <span className="font-extrabold text-[#2E7D32] tabular-nums">
                          {formatRs(ord.total)}
                        </span>
                      </div>
                      <p className="font-semibold text-[#1E2420]">
                        {ord.customerName} · <span className="tabular-nums">{ord.customerPhone}</span>
                      </p>
                      <p className="text-[#5B635D]">
                        {houseAddress || 'GPS Pin Location'}
                        {landmark ? ` (${landmark})` : ''}
                      </p>
                      <div className="flex items-center gap-2 pt-1">
                        <a
                          href={mapUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[32px] px-3 rounded-full bg-[#2E7D32] text-[#F8F6F0] font-bold inline-flex items-center gap-1.5"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>Open GPS Pin</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        {ord.customerPhone && (
                          <a
                            href={`tel:${ord.customerPhone.replace(/[^\d+]/g, '')}`}
                            className="min-h-[32px] px-3 rounded-full border border-[#E4DFD3] text-[#5B635D] font-semibold inline-flex items-center gap-1"
                          >
                            <Phone className="w-3 h-3 text-[#2E7D32]" />
                            <span>Call Buyer</span>
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </FlatBottomSheet>

      {/* Page 26: Collect Cash from Rider Flat Bottom Sheet */}
      {(() => {
        const parsedCollectAmt =
          collectMode === 'full'
            ? collectPendingTotal
            : Math.max(0, Math.round(Number(collectAmount) || 0));
        const remainingAfterCollect = Math.max(0, collectPendingTotal - parsedCollectAmt);
        const nowLabel = new Date().toLocaleString('en-PK', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
        const deliveredCountForCollect = collectRider
          ? deliveredTodayByRider[collectRider.uid] || unsettledByRider[collectRider.uid]?.orderCount || 0
          : 0;

        return (
          <FlatBottomSheet
            open={Boolean(collectRider)}
            title="Collect Cash from Rider"
            onClose={() => setCollectRider(null)}
            onSubmit={handleConfirmCollectCash}
            submitLabel={`✓ Collect & Confirm Cash (${formatRs(parsedCollectAmt)})`}
            saving={collectingCash}
            helperNote="Transaction will be instantly recorded in Khata Book Daily activity."
          >
            <div className="space-y-4">
              {/* Rider Details Hairline Summary (Page 26) */}
              {collectRider && (
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E4DFD3]">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#5B635D]">
                      Rider Details
                    </p>
                    <p className="text-sm font-extrabold text-[#1E2420] mt-0.5 truncate">
                      {collectRider.name}
                    </p>
                    <p className="text-[11px] text-[#5B635D] mt-0.5 tabular-nums">
                      {collectRider.active ? 'Active' : 'Offline'} · {collectRider.phone} ·{' '}
                      {deliveredCountForCollect} Orders Delivered today
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-extrabold text-[#2E7D32] tabular-nums">
                      {formatRs(collectPendingTotal)} Pending COD
                    </p>
                    <p className="text-[10px] text-[#5B635D]">Total cash with rider</p>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-2">
                  Collection Type *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCollectMode('full');
                      setCollectAmount(String(collectPendingTotal));
                    }}
                    className={`min-h-[38px] px-2 rounded-full text-xs font-bold transition ${
                      collectMode === 'full'
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {collectMode === 'full' ? '✓ ' : ''}Collect Full Amount ({formatRs(collectPendingTotal)})
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectMode('partial')}
                    className={`min-h-[38px] px-2 rounded-full text-xs font-bold transition ${
                      collectMode === 'partial'
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {collectMode === 'partial' ? '✓ ' : ''}Collect Partial Amount
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Amount Collected (Rs) *
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={Math.max(1, collectPendingTotal)}
                  disabled={collectMode === 'full'}
                  value={collectMode === 'full' ? String(collectPendingTotal) : collectAmount}
                  onChange={(e) => setCollectAmount(e.target.value)}
                  className="flat-input text-2xl font-extrabold tabular-nums disabled:text-[#2E7D32]"
                />
                <p className="text-[11px] font-semibold text-[#2E7D32] mt-1 tabular-nums">
                  Rider pending COD balance will reset to {formatRs(remainingAfterCollect)}
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-2">
                  Received In *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCollectReceivedIn('cash')}
                    className={`min-h-[38px] px-2 rounded-full text-xs font-bold transition ${
                      collectReceivedIn === 'cash'
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {collectReceivedIn === 'cash' ? '✓ ' : ''}Cash Galla (Physical Cash)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCollectReceivedIn('bank')}
                    className={`min-h-[38px] px-2 rounded-full text-xs font-bold transition ${
                      collectReceivedIn === 'bank'
                        ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                        : 'border border-[#E4DFD3] text-[#5B635D]'
                    }`}
                  >
                    {collectReceivedIn === 'bank' ? '✓ ' : ''}Business Bank Account
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-2">
                  Received By *
                </label>
                <div className="flex flex-wrap gap-2">
                  {RECEIVED_BY_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setCollectReceivedBy(opt)}
                      className={`min-h-[36px] px-3.5 rounded-full text-xs font-bold transition ${
                        collectReceivedBy === opt
                          ? 'bg-[#EBF2EC] text-[#2E7D32] border border-[#2E7D32]'
                          : 'border border-[#E4DFD3] text-[#5B635D]'
                      }`}
                    >
                      {collectReceivedBy === opt ? '✓ ' : ''}
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Collection Date &amp; Time *
                </label>
                <div className="flat-input flex items-center gap-2 text-xs font-semibold text-[#1E2420] tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-[#5B635D] shrink-0" />
                  <span>Today · {nowLabel}</span>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase tracking-wider text-[#5B635D] mb-1">
                  Remarks / Notes (Optional)
                </label>
                <input
                  type="text"
                  value={collectNote}
                  onChange={(e) => setCollectNote(e.target.value)}
                  placeholder="e.g. Full COD collected for delivered orders today"
                  className="flat-input"
                />
              </div>

              <p className="text-[11px] text-[#5B635D] pt-1">
                Collected cash will be added directly to Daily{' '}
                {collectReceivedIn === 'bank' ? 'Business Bank Account' : 'Cash In Hand (Galla)'}{' '}
                and reflected in Khata Book.
              </p>
            </div>
          </FlatBottomSheet>
        );
      })()}
    </div>
  );
};
