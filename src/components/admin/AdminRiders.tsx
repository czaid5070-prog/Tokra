// v7 - English-only Admin Riders with Cash Settlement Tracking
import React, { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Pencil, Plus, Save, Trash2, UserCheck, UserX, Wallet, X } from 'lucide-react';
import {
  ApiError,
  createRiderAccount,
  deleteRiderProfile,
  fetchAdminRiderSettlements,
  settleRiderCash,
  updateRiderAccount,
} from '../../lib/apiService';
import type { Rider, RiderCashSettlement } from '../../types';
import { formatRs, formatShortDate } from '../../utils/labels';

interface AdminRidersProps {
  riders: Rider[];
  onRefresh: () => Promise<void>;
}

const USERNAME_REGEX = /^[a-z0-9_.-]{3,50}$/;

export const AdminRiders: React.FC<AdminRidersProps> = ({ riders, onRefresh }) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showCreatePwd, setShowCreatePwd] = useState(false);

  const [creating, setCreating] = useState(false);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [confirmSettleUid, setConfirmSettleUid] = useState<string | null>(null);
  const [unsettledByRider, setUnsettledByRider] = useState<
    Record<string, { unsettledCashTotal: number; orderCount: number }>
  >({});
  const [settlementHistory, setSettlementHistory] = useState<RiderCashSettlement[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [editingRider, setEditingRider] = useState<Rider | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [showEditPwd, setShowEditPwd] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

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
      setErrorMsg(err instanceof ApiError ? err.message : 'Could not load rider cash settlements.');
    }
  }, []);

  useEffect(() => {
    void loadSettlements();
  }, [loadSettlements, riders.length]);

  const handleSettleCash = async (rider: Rider) => {
    setBusyUid(rider.uid);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await settleRiderCash(rider.uid);
      setConfirmSettleUid(null);
      setSuccessMsg(`Settled ${formatRs(res.settlement.amount)} cash from ${rider.name}.`);
      await loadSettlements();
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to settle rider cash.');
    } finally {
      setBusyUid(null);
    }
  };

  const handleCreateRider = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleanUsername = username.trim().toLowerCase();
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setErrorMsg('Username must be 3–50 characters (letters, numbers, _, ., -).');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }

    setCreating(true);
    try {
      await createRiderAccount({
        name: name.trim(),
        phone: phone.trim(),
        username: cleanUsername,
        password,
      });
      setName('');
      setPhone('');
      setUsername('');
      setPassword('');
      setSuccessMsg(`Rider "${cleanUsername}" created successfully.`);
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
    setEditUsername(rider.username || '');
    setEditPassword('');
    setShowEditPwd(false);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRider) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const cleanUsername = editUsername.trim().toLowerCase();
    if (!USERNAME_REGEX.test(cleanUsername)) {
      setErrorMsg('Please enter a valid username (3–50 letters, numbers, _, ., -).');
      return;
    }
    if (editPassword && editPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }

    setSavingEdit(true);
    try {
      await updateRiderAccount(editingRider.uid, {
        name: editName.trim(),
        phone: editPhone.trim(),
        username: cleanUsername,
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

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h2 className="text-lg sm:text-xl font-extrabold text-[#1A201C]">Delivery Riders</h2>
        <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-xs font-bold text-[#1B7F4B] tabular-nums">
          {riders.length}
        </span>
      </div>

      <form
        onSubmit={handleCreateRider}
        className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3 shadow-xs"
      >
        <h3 className="text-sm font-bold text-[#1A201C]">Add New Rider</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="rider-name" className="block text-xs font-semibold text-[#1A201C] mb-1">
              Rider Name *
            </label>
            <input
              id="rider-name"
              type="text"
              required
              placeholder="e.g. Ali Ahmad"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
            />
          </div>

          <div>
            <label htmlFor="rider-phone" className="block text-xs font-semibold text-[#1A201C] mb-1">
              Phone Number *
            </label>
            <input
              id="rider-phone"
              type="tel"
              required
              placeholder="03001234567"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
            />
          </div>

          <div>
            <label htmlFor="rider-username" className="block text-xs font-semibold text-[#1A201C] mb-1">
              Username *
            </label>
            <input
              id="rider-username"
              type="text"
              required
              autoComplete="off"
              placeholder="e.g. rider_ali"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
            />
          </div>

          <div>
            <label htmlFor="rider-password" className="block text-xs font-semibold text-[#1A201C] mb-1">
              Password *
            </label>
            <div className="relative">
              <input
                id="rider-password"
                type={showCreatePwd ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="Min 6 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 pe-10 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B7F4B]"
              />
              <button
                type="button"
                aria-label={showCreatePwd ? 'Hide rider password' : 'Show rider password'}
                onClick={() => setShowCreatePwd((v) => !v)}
                className="absolute inset-y-0 end-0 px-3 flex items-center text-stone-500 hover:text-[#1A201C]"
              >
                {showCreatePwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="text-xs font-semibold text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="text-xs font-semibold text-[#1B7F4B] bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
            {successMsg}
          </div>
        )}

        <button
          type="submit"
          disabled={creating}
          className="min-h-[42px] px-5 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition disabled:opacity-60"
        >
          <Plus className="w-4 h-4" />
          <span>{creating ? '...' : 'Create Rider Account'}</span>
        </button>
      </form>

      {editingRider && (
        <form
          onSubmit={handleSaveEdit}
          className="bg-white rounded-2xl border border-emerald-300 p-4 sm:p-5 space-y-3 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#1A201C] flex items-center gap-1.5">
              <KeyRound className="w-4 h-4 text-[#1B7F4B]" />
              <span>Edit / Reset Password: {editingRider.name}</span>
            </h3>
            <button
              type="button"
              onClick={() => setEditingRider(null)}
              aria-label="Close edit rider form"
              className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold mb-1">Name *</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Phone *</label>
              <input
                type="tel"
                required
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Username *</label>
              <input
                type="text"
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">New Password (optional)</label>
              <div className="relative">
                <input
                  type={showEditPwd ? 'text' : 'password'}
                  minLength={6}
                  placeholder="Leave blank to keep current"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-stone-300 px-3 pe-10 text-sm"
                />
                <button
                  type="button"
                  aria-label={showEditPwd ? 'Hide new password' : 'Show new password'}
                  onClick={() => setShowEditPwd((v) => !v)}
                  className="absolute inset-y-0 end-0 px-3 flex items-center text-stone-500 hover:text-[#1A201C]"
                >
                  {showEditPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditingRider(null)}
              className="min-h-[38px] px-4 rounded-xl border border-stone-300 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="min-h-[38px] px-4 rounded-xl bg-[#1B7F4B] hover:bg-[#15663C] text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Save className="w-4 h-4" />
              <span>{savingEdit ? '...' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      )}

      {riders.length === 0 ? (
        <div className="bg-white rounded-xl border border-stone-200 p-6 text-center text-sm text-[#5C665F]">
          No riders added yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {riders.map((r) => {
            const isBusy = busyUid === r.uid;
            return (
              <article
                key={r.uid}
                className="bg-white rounded-xl border border-stone-200 p-3.5 space-y-2.5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[#1A201C] truncate">{r.name}</h3>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold border ${
                          r.active
                            ? 'bg-emerald-50 text-[#1B7F4B] border-emerald-200'
                            : 'bg-stone-100 text-stone-600 border-stone-200'
                        }`}
                      >
                        {r.active ? 'Active' : 'Disabled'}
                      </span>
                    </div>
                    <p className="text-xs text-[#5C665F] mt-0.5 tabular-nums">
                      @{r.username} · {r.phone}
                    </p>
                  </div>
                </div>

                {unsettledByRider[r.uid] && unsettledByRider[r.uid].unsettledCashTotal > 0 && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-bold text-amber-900 tabular-nums">
                      <Wallet className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Cash in Hand: {formatRs(unsettledByRider[r.uid].unsettledCashTotal)} (
                        {unsettledByRider[r.uid].orderCount})
                      </span>
                    </span>
                    {confirmSettleUid === r.uid ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSettleCash(r)}
                          className="min-h-[28px] px-2.5 rounded-lg bg-[#1B7F4B] text-white text-[11px] font-bold"
                        >
                          Confirm Settled
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmSettleUid(null)}
                          className="min-h-[28px] px-2 rounded-lg bg-white border border-amber-200 text-[11px] font-semibold text-amber-900"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmSettleUid(r.uid)}
                        className="min-h-[28px] px-2.5 rounded-lg bg-amber-800 hover:bg-amber-900 text-white text-[11px] font-bold"
                      >
                        Settle Cash
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-100">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => startEdit(r)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-[#1A201C] inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#1B7F4B]" />
                    <span>Edit / Reset Password</span>
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleToggleActive(r)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-[#1A201C] inline-flex items-center gap-1"
                  >
                    {r.active ? (
                      <>
                        <UserX className="w-3.5 h-3.5 text-amber-600" />
                        <span>Disable</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3.5 h-3.5 text-[#1B7F4B]" />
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
                        className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-xs font-bold"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteUid(null)}
                        className="min-h-[34px] px-2 rounded-lg border border-stone-200 text-xs font-semibold text-stone-600"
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
                      className="min-h-[34px] px-2.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold inline-flex items-center gap-1 ms-auto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {settlementHistory.length > 0 && (
        <section className="bg-white rounded-2xl border border-stone-200 p-4 sm:p-5 space-y-3 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#1A201C] flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-[#1B7F4B]" />
              <span>Recent Cash Settlements</span>
            </h3>
            <span className="text-xs font-semibold text-stone-500 tabular-nums">
              {settlementHistory.length} recorded
            </span>
          </div>
          <div className="divide-y divide-stone-100">
            {settlementHistory.slice(0, 15).map((s) => (
              <div
                key={s.id}
                className="py-2.5 flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-[#1A201C] truncate">
                    {s.riderName || 'Rider'}
                    <span className="font-normal text-stone-500 ms-1.5">
                      · {s.orderIds.length} {s.orderIds.length === 1 ? 'order' : 'orders'}
                    </span>
                  </p>
                  <p className="text-[11px] text-stone-500">
                    {formatShortDate(s.dateKey)}
                    {s.note ? ` · ${s.note}` : ''}
                  </p>
                </div>
                <span className="font-extrabold text-[#1B7F4B] tabular-nums shrink-0">
                  {formatRs(s.amount)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
