import { useState, useEffect, useCallback, useRef } from "react";
import {
  X,
  Check,
  Phone,
  MapPin,
  Menu,
  RefreshCw,
  Lock,
  Package,
  Trash2,
  UtensilsCrossed,
Save,
  FileText,
  Search,
  Download,
  Share2,
  Clock,
  ChevronDown,
  ArrowLeftRight,
  Plus,
  Minus,
  RotateCcw,
} from "lucide-react";
import {
  FONTS,
  PAYMENT_QR_PATH,
  CATS,
  STATUS,
  Logo,
  StatusPill,
  SnackTypeBadge,
  rupee,
  loadAdminMenu,
  loadAdminInventory,
  updateInventoryField,
  fetchOrders,
  fetchArchivedOrders,
  archiveOrdersApi,
  deletePaidSyncedOrdersApi,
  updateOrderStatusApi,
  acceptEditedOrderApi,
  updatePaymentStatusApi,
  paymentMethodLabel,
  deliverySlotLabel,
  deliveryDateLabel,
  downloadInvoice,
  shareInvoiceOnWhatsApp,
  shareDeclineOnWhatsApp,
  fetchInvoiceBatchInfo,
  downloadInvoiceBatch,
  syncToSheets,
  adminLogin,
  checkAdminSession,
  adminLogout,
  deleteCompletedOrderApi,
  fetchSalesSummary,
} from "./lib/kitchen.jsx";
import { normalizeSummaryRows, summaryInRange, summaryTotals, groupSummary } from "./lib/salesSummary.js";

import { formatIndiaDate, formatIndiaDateTime, indiaCalendarDateKey, indiaRangeBounds, indiaWeekLabel } from "./lib/dateTime.js";
import ItemsManager from "./components/ItemsManager.jsx";
import { deliveryTimeHasStarted } from "./lib/orderTiming.js";

/* ---------------------------------------------------------
   Admin dashboard (secret route /nashi)
--------------------------------------------------------- */
export default function Admin() {
  const [unlocked, setUnlocked] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [loginPending, setLoginPending] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [dashboardError, setDashboardError] = useState("");
  const [dashboardNotice, setDashboardNotice] = useState("");
  const [tab, setTab] = useState("pending");
  const [section, setSection] = useState("orders");
  const [primaryNavOpen, setPrimaryNavOpen] = useState(false);
  const [invoiceGroup, setInvoiceGroup] = useState("recent"); // recent | day | week
  const [salesGroup, setSalesGroup] = useState("day"); // day | week
  const [qrPreviewFailed, setQrPreviewFailed] = useState(false);
  // Flexible date-range filtering (all / day / week / month) applied to invoices & sales
  const [invRange, setInvRange] = useState("all");
  const [invRefDate, setInvRefDate] = useState(() => indiaCalendarDateKey());
  const [invSearch, setInvSearch] = useState("");
  // Sub-tabs within the invoices & sales sections
  const [invSub, setInvSub] = useState("list"); // list | payments
  // Payments sub-tab (paid / unpaid)
  const [payTab, setPayTab] = useState("unpaid"); // paid | unpaid

  const [inventory, setInventory] = useState({});
  const [menu, setMenu] = useState([]);
  const [orders, setOrders] = useState([]);
  const [archived, setArchived] = useState([]);
  // Permanent daily sales totals (never reduced by bulk clean-up).
  const [salesSummary, setSalesSummary] = useState([]);
  // Order ids whose payment toggle request is in flight (blocks double taps).
  const paymentInFlightRef = useRef(new Set());
  const [priceDraft, setPriceDraft] = useState({});
  const [stockDraft, setStockDraft] = useState({});
  const [invoiceBatchInfo, setInvoiceBatchInfo] = useState({ totalInvoices: 0, batchSize: 3, totalBatches: 0 });
  const [downloadingBatch, setDownloadingBatch] = useState(null);
  const [expandedOrders, setExpandedOrders] = useState({});
  const [orderDrafts, setOrderDrafts] = useState({});
  const [editedAcceptPending, setEditedAcceptPending] = useState({});

  const refreshMenu = useCallback(async () => setMenu(await loadAdminMenu()), []);
  const refreshInventory = useCallback(async () => setInventory(await loadAdminInventory()), []);
  // In-flight optimistic status overrides (orderId -> status). These are merged
  // into the fetched list so a stale server snapshot (captured while an accept/decline
  // request is still in flight) can't clobber the optimistic status back to pending.
  const orderStatusOverrideRef = useRef({});
  const refreshOrders = useCallback(async () => {
    const fetched = await fetchOrders();
    const O = orderStatusOverrideRef.current;
    setOrders(fetched.map((o) => (O[o.id] ? { ...o, status: O[o.id] } : o)));
  }, []);
  const refreshArchived = useCallback(async () => setArchived(await fetchArchivedOrders()), []);
  const refreshSales = useCallback(async () => setSalesSummary(normalizeSummaryRows(await fetchSalesSummary())), []);
  const refreshBatchInfo = useCallback(async () => {
    try {
      setInvoiceBatchInfo(await fetchInvoiceBatchInfo());
    } catch {
      setInvoiceBatchInfo({ totalInvoices: 0, batchSize: 3, totalBatches: 0 });
    }
  }, []);

  useEffect(() => {
    checkAdminSession()
      .then(setUnlocked)
      .catch((err) => setError(err.message || "Staff service is temporarily unavailable"))
      .finally(() => setAuthChecking(false));
    const lock = () => setUnlocked(false);
    const showApiError = (event) => setDashboardError(event.detail?.message || "The request failed");
    window.addEventListener("semis-admin-unauthorized", lock);
    window.addEventListener("semis-api-error", showApiError);
    return () => {
      window.removeEventListener("semis-admin-unauthorized", lock);
      window.removeEventListener("semis-api-error", showApiError);
    };
  }, []);

  // Move focus into the drawer when it opens and back to its trigger when it
  // closes, so keyboard and screen-reader users are not left behind it.
  const navCloseRef = useRef(null);
  const navTriggerRef = useRef(null);
  const navWasOpen = useRef(false);
  useEffect(() => {
    if (primaryNavOpen) navCloseRef.current?.focus({ preventScroll: true });
    else if (navWasOpen.current && navTriggerRef.current?.isConnected) navTriggerRef.current.focus({ preventScroll: true });
    navWasOpen.current = primaryNavOpen;
  }, [primaryNavOpen]);

  useEffect(() => {
    const closePrimaryNav = (event) => {
      if (event.key === "Escape") setPrimaryNavOpen(false);
    };
    window.addEventListener("keydown", closePrimaryNav);
    return () => window.removeEventListener("keydown", closePrimaryNav);
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    const timer = setTimeout(() => {
      Promise.allSettled([
        refreshMenu(), refreshArchived(), refreshInventory(),
        refreshOrders(), refreshBatchInfo(), refreshSales(),
      ]);
    }, 0);
    return () => clearTimeout(timer);
  }, [unlocked, refreshMenu, refreshArchived, refreshInventory, refreshOrders, refreshBatchInfo, refreshSales]);

  const refreshAll = async () => {
    setDashboardError("");
    await Promise.allSettled([
      refreshMenu(), refreshArchived(), refreshInventory(),
      refreshOrders(), refreshBatchInfo(), refreshSales(),
    ]);
  };

  const tryUnlock = async () => {
    if (!code || loginPending) return;
    setLoginPending(true);
    setError("");
    try {
      await adminLogin(code);
      setUnlocked(true);
      setCode("");
    } catch (err) {
      setError(err.message || "Unable to sign in");
    } finally {
      setLoginPending(false);
    }
  };

  const signOut = async () => {
    try {
      await adminLogout();
    } finally {
      setUnlocked(false);
      setCode("");
    }
  };

  const setOrderStatus = async (id, status) => {
    const order = orders.find((o) => o.id === id);
    let committed = false;
    // Register the in-flight override so a stale refresh can't clobber the
    // optimistic status back to pending while the request is in progress.
    orderStatusOverrideRef.current = { ...orderStatusOverrideRef.current, [id]: status };
    // Optimistic local update for instant UI feedback
    setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status } : o)));
    try {
      await updateOrderStatusApi(id, status);
      committed = true;

      // Status change committed to the DB — drop the override so the next
      // refresh reflects authoritative server state, then re-sync to converge.
      const O = { ...orderStatusOverrideRef.current };
      delete O[id];
      orderStatusOverrideRef.current = O;
      await refreshOrders();
      await refreshInventory();
      await refreshBatchInfo();
      if (status === "completed") await refreshSales();
    } catch {
      const O = { ...orderStatusOverrideRef.current };
      delete O[id];
      orderStatusOverrideRef.current = O;
      // Revert only when the mutation itself failed. If a later refresh failed,
      // the server change is already authoritative and must remain visible.
      if (!committed && order) {
        setOrders((prev) => prev.map((o) => (o.id === id ? { ...o, status: order.status } : o)));
      }
    }
    return committed;
  };

  // Bring an order that was declined by mistake back to Pending. The server
  // keeps its lines, prices, total and invoice number, changes no stock (it
  // was put back on decline) and resets payment to Not paid. In Pending it can
  // be edited, accepted or declined again like any other pending order.
  const reopenDeclinedOrder = async (order) => {
    const confirmed = window.confirm(
      `Move this declined order back to Pending?\n\n` +
      `${order.customer.name} · ${order.id} · ${rupee(order.total)}\n\n` +
      `Its items and prices stay the same and no stock changes until you accept it. ` +
      `Payment is reset to Not paid.`
    );
    if (!confirmed) return;
    // Drop any editor state left over from before the decline, so the order
    // opens with its saved lines.
    setOrderDrafts((current) => { const next = { ...current }; delete next[order.id]; return next; });
    setExpandedOrders((current) => ({ ...current, [order.id]: false }));
    setDashboardNotice("");
    if (await setOrderStatus(order.id, "pending")) {
      setDashboardNotice(`Order ${order.id} (${order.customer.name}) moved back to Pending.`);
    }
  };

  const toggleOrderEditor = (order) => {
    setExpandedOrders((current) => ({ ...current, [order.id]: !current[order.id] }));
    setOrderDrafts((current) => current[order.id] ? current : {
      ...current,
      [order.id]: order.items.map((item) => ({
        originalId: item.id, originalName: item.name, originalPrice: item.price,
        id: item.id, name: item.name, qty: item.qty, price: item.price, category: item.category,
        included: true, swapOpen: false,
      })),
    });
  };

  const patchDraftLine = (orderId, index, updater) => {
    setOrderDrafts((current) => {
      const lines = [...(current[orderId] || [])];
      if (!lines[index]) return current;
      lines[index] = typeof updater === "function" ? updater(lines[index]) : { ...lines[index], ...updater };
      return { ...current, [orderId]: lines };
    });
  };

  const adjustDraftQty = (orderId, index, direction) => {
    patchDraftLine(orderId, index, (line) => {
      const selected = menu.find((item) => item.id === line.id);
      const step = Number(selected?.step) || 1;
      const minQty = Number(selected?.minQty) || 1;
      const next = Math.round((Number(line.qty) + direction * step) * 1000) / 1000;
      return { ...line, qty: Math.max(minQty, next) };
    });
  };

  const swapDraftItem = (orderId, index, itemId) => {
    const selected = menu.find((item) => item.id === itemId);
    if (!selected) return;
    // Swapping back to the line's original item restores its saved price, as
    // the server does; any other item is charged at its current price.
    patchDraftLine(orderId, index, (line) => (selected.id === line.originalId ? {
      ...line,
      id: selected.id,
      name: line.originalName,
      price: line.originalPrice,
      swapOpen: false,
    } : {
      ...line,
      id: selected.id,
      name: selected.name,
      price: selected.price,
      qty: Number(selected.minQty) || 1,
      swapOpen: false,
    }));
  };

  const omitShortageItems = (order) => {
    const shortageGroups = new Set((order.stockShortages || []).map((shortage) => shortage.stockGroupId));
    setOrderDrafts((current) => ({
      ...current,
      [order.id]: (current[order.id] || []).map((line) => {
        const selected = menu.find((item) => item.id === line.id);
        const stockGroupId = selected?.stockGroupId || line.id;
        return shortageGroups.has(stockGroupId) ? { ...line, included: false } : line;
      }),
    }));
  };

  const handleAcceptEditedOrder = async (order) => {
    const draft = orderDrafts[order.id] || [];
    const items = draft.filter((line) => line.included).map((line) => ({ id: line.id, qty: line.qty }));
    if (!items.length || editedAcceptPending[order.id]) {
      if (!items.length) setDashboardError("Include at least one item before accepting the order.");
      return;
    }
    setDashboardError("");
    setDashboardNotice("");
    setEditedAcceptPending((current) => ({ ...current, [order.id]: true }));
    try {
      const accepted = await acceptEditedOrderApi(order.id, items);
      const shortages = accepted?.stock_shortages || [];
      if (shortages.length) {
        setDashboardNotice(`Order ${order.id} accepted. Still to prepare: ${shortages
          .map((s) => `${s.name} (short ${Number(s.shortage)})`).join(", ")}. Only stock on hand was deducted.`);
      }
      setExpandedOrders((current) => ({ ...current, [order.id]: false }));
      setOrderDrafts((current) => { const next = { ...current }; delete next[order.id]; return next; });
      await Promise.allSettled([refreshOrders(), refreshInventory(), refreshBatchInfo()]);
    } catch {
      // parseApiResponse already surfaces the actionable server message in the admin error banner.
    } finally {
      setEditedAcceptPending((current) => ({ ...current, [order.id]: false }));
    }
  };

  const togglePayment = async (id) => {
    // The order may live in either the active list or the archived list
    // (old invoices). Find it in whichever array (or both) holds it.
    const active = orders.find((o) => o.id === id);
    const arch = archived.find((o) => o.id === id);
    const order = active || arch;
    // Ignore a second tap while this order's request is still in flight;
    // otherwise a fast double tap would send "paid" then "unpaid".
    if (!order || paymentInFlightRef.current.has(id)) return;
    paymentInFlightRef.current.add(id);
    const prev = order.paymentStatus;
    const next = prev === "paid" ? "unpaid" : "paid";

    // Optimistic update — apply locally immediately for instant UI feedback.
    // Update BOTH arrays so archived invoices (shown in the Payments view)
    // also move paid/unpaid correctly.
    const patch = (o) => (o.id === id ? { ...o, paymentStatus: next } : o);
    const revert = (o) => (o.id === id ? { ...o, paymentStatus: prev } : o);
    setOrders((p) => p.map(patch));
    setArchived((p) => p.map(patch));

    try {
      await updatePaymentStatusApi(id, next);
    } catch {
      // Revert on failure
      setOrders((p) => p.map(revert));
      setArchived((p) => p.map(revert));
    } finally {
      paymentInFlightRef.current.delete(id);
    }
  };

  const toggleAvailability = async (itemId) => {
    const current = inventory[itemId];
    const wasAvailable = current?.available !== false;
    // Optimistic local update for instant feedback
    setInventory((prev) => ({ ...prev, [itemId]: { ...prev[itemId], available: !wasAvailable } }));
    try {
      await updateInventoryField(itemId, { available: !wasAvailable });
      await Promise.all([refreshMenu(), refreshInventory()]);
    } catch {
      setInventory((prev) => ({ ...prev, [itemId]: { ...prev[itemId], available: wasAvailable } }));
    }
  };

  const savePrice = async (itemId) => {
    const raw = priceDraft[itemId];
    if (raw === undefined || raw === "") return;
    const price = Math.max(0, Math.round(Number(raw) * 100) / 100);
    if (!Number.isFinite(price)) return;
    // Optimistic local update for instant feedback
    setInventory((prev) => ({ ...prev, [itemId]: { ...prev[itemId], price } }));
    try {
      await updateInventoryField(itemId, { price });
    } catch {
      setInventory((prev) => ({ ...prev, [itemId]: { ...prev[itemId], price: currentPriceOf(itemId) } }));
    }
    setPriceDraft((d) => {
      const copy = { ...d };
      delete copy[itemId];
      return copy;
    });
  };

  const saveStock = async (itemId) => {
    const stockGroupId = inventory[itemId]?.stockGroupId || itemId;
    const raw = stockDraft[stockGroupId];
    if (raw === undefined || raw === "") return;
    const stock = Number(raw);
    if (!Number.isInteger(stock) || stock < 0) return;
    try {
      await updateInventoryField(itemId, { stock });
      await refreshInventory();
      await refreshOrders();
    } catch {
      return;
    }
    setStockDraft((d) => {
      const copy = { ...d };
      delete copy[stockGroupId];
      return copy;
    });
  };
  const currentPriceOf = (itemId) => (inventory[itemId]?.price != null ? inventory[itemId].price : menu.find((m) => m.id === itemId)?.price);

  // Clear all orders in a status tab, marking them archived in the shared DB
  // (so every admin sees the same historical invoices/sales).
  const clearTab = async (status) => {
    const toClear = orders.filter((o) => o.status === status);
    if (toClear.length === 0) return;
    await archiveOrdersApi(toClear.map((o) => o.id));
    await refreshArchived();
    await refreshOrders();
  };

  // Bulk clean-up of genuine, paid and synced sales. Daily sales totals are kept.
  // Active and archived lists both refresh, since eligible orders can be in either.
  const deletePaidSynced = async () => {
    const deletedCount = await deletePaidSyncedOrdersApi();
    alert(`Deleted ${deletedCount} invoice${deletedCount === 1 ? "" : "s"}.`);
    await Promise.allSettled([refreshArchived(), refreshOrders()]);
  };

  // Permanently delete a single completed order that was recorded by mistake.
  // The backend removes its amount from the daily sales total; stock is not restored.
  const deleteCompletedOrder = async (order) => {
    const confirmed = window.confirm(
      `Delete this completed order because it was wrong?\n\n` +
      `${order.customer.name} · ${order.id} · ${rupee(order.total)}\n\n` +
      `This cannot be undone. The order is removed from Sales, its payment ` +
      `record is deleted, and the customer's invoice link will stop working. ` +
      `Stock is not changed.`
    );
    if (!confirmed) return;
    // Optimistic removal for instant feedback
    setOrders((prev) => prev.filter((o) => o.id !== order.id));
    try {
      await deleteCompletedOrderApi(order.id);
      await refreshSales();
    } catch {
      // Revert if the server rejected the deletion
      setOrders((prev) => {
        // Only re-insert if it isn't already back (concurrent refresh)
        if (prev.some((o) => o.id === order.id)) return prev;
        return [order, ...prev];
      });
    }
  };

  if (authChecking) {
    return <div className="sk-page-min bg-green-100 flex items-center justify-center text-green-800">Checking staff session...</div>;
  }

  if (!unlocked) {
    return (
      <div className="sk-page-min bg-green-100 flex items-center justify-center p-4" style={{ fontFamily: "var(--font-sans)" }}>
        <style>{FONTS}</style>
        <div className="w-full max-w-xs text-center">
          <div className="w-12 h-12 rounded-full bg-amber-400 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6 text-green-950" />
          </div>
          <h1 className="text-green-950 text-lg font-semibold mb-1" style={{ fontFamily: "var(--font-serif)" }}>Staff access</h1>
          <p className="text-green-800/70 text-sm mb-4">Enter the kitchen passcode to manage orders.</p>
          <input
            type="password"
            value={code}
            onChange={(e) => { setCode(e.target.value); setError(""); }}
            onKeyDown={(e) => e.key === "Enter" && tryUnlock()}
            className="w-full bg-white border border-green-300 rounded-lg px-3.5 py-2.5 text-sm text-green-950 text-center focus:outline-none focus:ring-2 focus:ring-amber-400 mb-2"
            placeholder="Passcode"
          />
          {error && <p className="text-red-500 text-xs mb-2">{error}</p>}
          <button disabled={loginPending} onClick={tryUnlock} className="w-full py-2.5 rounded-lg bg-amber-400 text-green-950 font-semibold hover:bg-amber-300 disabled:opacity-60 transition-colors shadow-sm">
            {loginPending ? "Signing in..." : "Unlock"}
          </button>
        </div>
      </div>
    );
  }

  const counts = {
    pending: orders.filter((o) => o.status === "pending").length,
    accepted: orders.filter((o) => o.status === "accepted").length,
    declined: orders.filter((o) => o.status === "declined").length,
    completed: orders.filter((o) => o.status === "completed").length,
  };
  const filtered = orders.filter((o) => o.status === tab).sort((a, b) => b.createdAt - a.createdAt);
  const allInvoiceOrders = [...archived, ...orders];

/* ---------- Shared date-range helpers ---------- */
  const fmtDate = (ts) => formatIndiaDate(ts);

  const weekLabel = indiaWeekLabel;
  const rangeBounds = indiaRangeBounds;

  const inRange = (o) => {
    if (invRange === "all") return true;
    const { start, end } = rangeBounds(invRange, invRefDate);
    return o.createdAt >= start && o.createdAt <= end;
  };

  // Flexible date-range filter controls (used by both Invoices & Sales)
  const RangeFilter = (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex gap-1 border border-green-300 rounded-lg overflow-hidden bg-white">
        {[
          { id: "all", label: "All" },
          { id: "day", label: "Day" },
          { id: "week", label: "Week" },
          { id: "month", label: "Month" },
        ].map((r) => (
          <button
            key={r.id}
            onClick={() => setInvRange(r.id)}
            className={`px-3 py-1.5 text-sm font-medium transition-colors ${
              invRange === r.id ? "bg-amber-400 text-green-950" : "text-green-800 hover:bg-green-50"
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>
      {invRange !== "all" && (
        <input
          type="date"
          value={invRefDate}
          onChange={(e) => setInvRefDate(e.target.value)}
          className="px-3 py-1.5 rounded-lg border border-green-300 bg-white text-sm text-green-950 focus:outline-none focus:ring-2 focus:ring-amber-400"
        />
      )}
    </div>
  );

  // Shared Payments view: lists paid / unpaid completed orders with their order id
  const PaymentsView = () => {
    const base = allInvoiceOrders.filter((o) => o.status === "completed" && inRange(o));
    const list = base
      .filter((o) => (o.paymentStatus || "unpaid") === payTab)
      .sort((a, b) => b.createdAt - a.createdAt);
    const total = list.reduce((s, o) => s + (o.total || 0), 0);
    return (
      <div>
        <div className="flex gap-2 mb-4">
          {["unpaid", "paid"].map((p) => {
            const n = base.filter((o) => (o.paymentStatus || "unpaid") === p).length;
            return (
              <button
                key={p}
                onClick={() => setPayTab(p)}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium border ${
                  payTab === p ? "bg-amber-400 text-green-950 border-amber-400" : "border-green-300 bg-white text-green-800"
                }`}
              >
                {p === "paid" ? "Paid" : "Not Paid"} ({n})
              </button>
            );
          })}
        </div>

        {list.length === 0 && (
          <div className="text-center py-12 text-green-800/50">
            <UtensilsCrossed className="w-8 h-8 mx-auto mb-2 opacity-50" />
            No {payTab === "paid" ? "paid" : "unpaid"} customers in this range.
          </div>
        )}

        <div className="space-y-3">
          {list.map((o) => (
            <div key={o.id} className="border border-green-200 bg-white rounded-xl p-4 shadow-sm">
              <div className="flex flex-wrap justify-between gap-2 items-start mb-2">
                <div>
                  <div className="font-mono text-xs text-amber-600">{o.invoiceId || o.id}</div>
                  <div className="font-mono text-xs text-green-800/50 mt-0.5">Order ID: {o.id}</div>
                  <div className="text-green-950 font-semibold mt-1">{o.customer.name}</div>
                  <div className="flex items-center gap-1.5 text-green-800/70 text-xs mt-0.5">
                    <Phone className="w-3 h-3" /> {o.customer.phone}
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-green-100 text-green-800">{o.customer.mode}</span>
                  </div>
                  <div className="text-green-800/60 text-xs mt-0.5">Ordered: {formatIndiaDateTime(o.createdAt)}</div>
                  {(o.customer.deliveryDate || o.customer.deliverySlot) && (
                    <div className="text-amber-700 text-xs mt-0.5 font-medium">
                      Wants it: {deliveryDateLabel(o.customer.deliveryDate)}{o.customer.deliverySlot ? `, ${deliverySlotLabel(o.customer.deliverySlot)}` : ""}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ring-1 ${
                    (o.paymentStatus || "unpaid") === "paid"
                      ? "bg-emerald-100 text-emerald-700 ring-emerald-300"
                      : "bg-red-50 text-red-600 ring-red-200"
                  }`}>
                    {(o.paymentStatus || "unpaid") === "paid" ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />}
                    {(o.paymentStatus || "unpaid") === "paid" ? "Paid" : "Not paid"}
                  </span>
                  <div className="font-semibold text-amber-600 mt-2">{rupee(o.total)}</div>
                </div>
              </div>
              <div className="border-t border-green-100 pt-3 space-y-1">
                {o.items.map((i) => (
                  <div key={i.id} className="flex justify-between text-sm text-green-900">
                    <span>{i.name} × {i.qty}</span>
                    <span>{rupee(i.price * i.qty)}</span>
                  </div>
                ))}
              </div>
              <div className="flex justify-end mt-3 pt-3 border-t border-green-100">
                <button
                  onClick={() => togglePayment(o.id)}
                  className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border ${
                    (o.paymentStatus || "unpaid") === "paid"
                      ? "border-red-300 text-red-600 hover:bg-red-50"
                      : "border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                  }`}
                >
                  {(o.paymentStatus || "unpaid") === "paid" ? <X className="w-3.5 h-3.5" /> : <Check className="w-3.5 h-3.5" />}
                  {(o.paymentStatus || "unpaid") === "paid" ? "Mark unpaid" : "Mark paid"}
                </button>
              </div>
            </div>
          ))}
        </div>
        {list.length > 0 && (
          <p className="text-xs text-green-800/50 mt-3">
            {list.length} {payTab === "paid" ? "paid" : "unpaid"} order(s) &middot; total {rupee(total)}
          </p>
        )}
      </div>
    );
  };

  const primarySections = [
    { id: "orders", label: "Orders", index: "01" },
    { id: "invoices", label: "Invoices", index: "02" },
    { id: "items", label: "Items", index: "03" },
    { id: "inventory", label: "Inventory", index: "04" },
    { id: "sales", label: "Sales", index: "05" },
  ];
  const selectPrimarySection = (id) => {
    setSection(id);
    setPrimaryNavOpen(false);
  };

  return (
    <div className="admin-dashboard-shell bg-green-100 text-green-950" style={{ fontFamily: "var(--font-sans)" }}>
      <style>{FONTS}</style>

      <aside
        className={`admin-primary-nav ${primaryNavOpen ? "is-open" : ""}`}
        aria-label="Admin sections"
        inert={!primaryNavOpen}
      >
        <div className="admin-primary-nav__panel">
          <div className="admin-primary-nav__heading">
            <div>
              <p className="admin-primary-nav__eyebrow">Kitchen dashboard</p>
              <p className="admin-primary-nav__where">Where to?</p>
            </div>
            <button
              ref={navCloseRef}
              type="button"
              className="admin-primary-nav__close"
              onClick={() => setPrimaryNavOpen(false)}
              aria-label="Close admin navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="admin-primary-nav__links" aria-label="Primary admin navigation">
            {primarySections.map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => selectPrimarySection(item.id)}
                className={`admin-primary-nav__item ${section === item.id ? "is-active" : ""}`}
                aria-current={section === item.id ? "page" : undefined}
              >
                <span>{item.label}</span>
                <span className="admin-primary-nav__index" aria-hidden="true">{item.index}</span>
              </button>
            ))}
          </nav>

          <div className="admin-primary-nav__footer">
            <button type="button" onClick={signOut} className="admin-primary-nav__signout">
              <span>Sign out</span>
              <span aria-hidden="true">↗</span>
            </button>
            <p>Staff controls</p>
          </div>
        </div>
      </aside>

      <button
        type="button"
        className={`admin-primary-nav__backdrop ${primaryNavOpen ? "is-visible" : ""}`}
        onClick={() => setPrimaryNavOpen(false)}
        aria-label="Close admin navigation"
        tabIndex={primaryNavOpen ? 0 : -1}
      />

      <div className="admin-dashboard-content sk-page-min flex flex-col">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur border-b border-green-200 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              ref={navTriggerRef}
              type="button"
              className="admin-primary-nav__trigger"
              onClick={() => setPrimaryNavOpen(true)}
              aria-expanded={primaryNavOpen}
              aria-label="Open admin navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="admin-header-logo min-w-0">
              <Logo />
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs text-green-800/60 uppercase tracking-widest">Kitchen dashboard</span>
            <button
              type="button"
              onClick={refreshAll}
              title="Refresh orders, inventory & sales"
              aria-label="Refresh orders, inventory and sales"
              className="admin-header-refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <main className="w-full max-w-5xl mx-auto px-4 py-6 flex-1">
        {dashboardError && (
          <div className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            <span>{dashboardError}</span>
            <button onClick={() => setDashboardError("")} className="font-semibold" aria-label="Dismiss error">×</button>
          </div>
        )}
        {dashboardNotice && (
          <div role="status" className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <span>{dashboardNotice}</span>
            <button onClick={() => setDashboardNotice("")} className="font-semibold" aria-label="Dismiss notice">×</button>
          </div>
        )}
        {section === "orders" && (
          <>
            <div className="mb-5">
              <div className={`admin-order-status-tabs is-${tab}`} role="tablist" aria-label="Order status">
                {["pending", "accepted", "declined", "completed"].map((t) => (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    key={t}
                    onClick={() => setTab(t)}
                    className={`admin-order-status-tab status-${t} ${tab === t ? "is-active" : ""}`}
                  >
                    <span className="admin-order-status-tab__initial" aria-hidden="true">
                      {STATUS[t].label.charAt(0)}
                    </span>
                    <span className="admin-order-status-tab__label">
                      {STATUS[t].label}
                    </span>
                    <span className="admin-order-status-tab__count">({counts[t]})</span>
                  </button>
                ))}
              </div>
              {(tab === "declined" || tab === "completed") && counts[tab] > 0 && (
                <button
                  onClick={() => { if (confirm(`Move all ${counts[tab]} ${tab} order(s) to the archive for a fresh start?`)) clearTab(tab); }}
                  className="admin-order-clear mt-2 px-3.5 py-2 rounded-lg text-sm font-semibold whitespace-nowrap border border-red-300 text-red-600 bg-red-50 hover:bg-red-100"
                >
                  <Trash2 className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />
                  Clear {STATUS[tab].label} ({counts[tab]})
                </button>
              )}
            </div>

            {filtered.length === 0 && (
              <div className="text-center py-16 text-green-800/50">
                <UtensilsCrossed className="w-8 h-8 mx-auto mb-2 opacity-50" />
                No {tab} orders right now.
              </div>
            )}

            <div className="space-y-3">
              {filtered.map((o) => (
                <div key={o.id} className="border border-green-200 bg-white rounded-xl p-4 shadow-sm">
                  <div className="flex flex-wrap justify-between gap-2 items-start mb-3">
                    <div>
                      <div className="font-mono text-xs text-green-800/50">{o.id}</div>
                      <div className="text-green-950 font-semibold">{o.customer.name}</div>
                      <div className="text-green-800/60 text-xs mt-0.5">Ordered: {formatIndiaDateTime(o.createdAt)}</div>
                      <div className="flex items-center gap-1.5 text-green-800/70 text-xs mt-0.5">
                        <Phone className="w-3 h-3" /> {o.customer.phone}
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-green-100 text-green-800">{o.customer.mode}</span>
                        {paymentMethodLabel(o.paymentMethod) && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-700">
                            {paymentMethodLabel(o.paymentMethod)}
                          </span>
                        )}
                      </div>
                      {(o.customer.deliveryDate || o.customer.deliverySlot) && (
                        <div className="flex items-center gap-1.5 text-amber-700 text-xs mt-1 font-medium">
                          <Clock className="w-3 h-3 shrink-0" />
                          {deliveryDateLabel(o.customer.deliveryDate)}
                          {o.customer.deliverySlot ? `, ${deliverySlotLabel(o.customer.deliverySlot)}` : ""}
                        </div>
                      )}
                      {o.status === "pending" && deliveryTimeHasStarted(o.customer.deliveryDate, o.customer.deliverySlot) && (
                        <p role="note" className="mt-1 max-w-sm rounded-md border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700">
                          The requested delivery time has started or passed. Confirm a new time with the customer before accepting.
                        </p>
                      )}
                      {o.customer.mode === "Delivery" && o.customer.address && (
                        <div className="flex items-start gap-1.5 text-green-800/70 text-xs mt-1 max-w-sm min-w-0">
                          <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                          <span className="break-all">{o.customer.address}</span>
                        </div>
                      )}
                      {o.customer.mode === "Delivery" && o.customer.location?.lat && o.customer.location?.lng && (
                        <div className="flex items-start gap-1.5 text-green-800/70 text-xs mt-1">
                          <MapPin className="w-3 h-3 mt-0.5 shrink-0" />
                          <a
                            href={`https://www.google.com/maps?q=${o.customer.location.lat},${o.customer.location.lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline hover:text-amber-600"
                          >
                            {o.customer.location.lat.toFixed(6)}, {o.customer.location.lng.toFixed(6)}
                          </a>
                        </div>
                      )}
                    </div>
                    <div className="flex gap-2 items-center">
                      {o.status === "pending" && (
                        <button
                          type="button"
                          onClick={() => toggleOrderEditor(o)}
                          aria-expanded={Boolean(expandedOrders[o.id])}
                          aria-label={expandedOrders[o.id] ? "Close order editing options" : "Open order editing options"}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-green-200 text-green-800 hover:bg-green-50"
                        >
                          <ChevronDown className={`h-4 w-4 transition-transform ${expandedOrders[o.id] ? "rotate-180" : ""}`} />
                        </button>
                      )}
                      <StatusPill status={o.status} />
                      {o.status === "accepted" && (
                        <button
                          onClick={() => togglePayment(o.id)}
                          className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border ${
                            o.paymentStatus === "paid"
                              ? "bg-emerald-100 text-emerald-700 border-emerald-300"
                              : "bg-red-50 text-red-600 border-red-200"
                          }`}
                        >
                          {o.paymentStatus === "paid" ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                          {o.paymentStatus === "paid" ? "Paid" : "Not paid"}
                        </button>
                      )}
                      {o.status === "declined" && (
                        <button
                          onClick={() => shareDeclineOnWhatsApp(o.customer.phone)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                        >
                          <Share2 className="w-3.5 h-3.5" /> Notify on WhatsApp
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="border-t border-green-100 pt-3 space-y-1">
                    {o.items.map((i) => (
                      <div key={i.id} className="flex items-center justify-between gap-2 text-sm text-green-900">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span>{i.name} × {i.qty}</span>
                          <SnackTypeBadge category={i.category} />
                        </span>
                        <span>{rupee(i.price * i.qty)}</span>
                      </div>
                    ))}
                  </div>
                  {o.status === "pending" && expandedOrders[o.id] && (() => {
                    const draft = orderDrafts[o.id] || [];
                    const editableMenu = menu.filter((item) => item.available && !item.isDraft);
                    // Group swap choices by menu category (Fried, Frozen, Mains), keeping menu order within each.
                    const knownCats = new Set(CATS.map((cat) => cat.id));
                    const swapGroups = [
                      ...CATS.map((cat) => ({ id: cat.id, name: cat.name, items: editableMenu.filter((item) => item.cat === cat.id) })),
                      { id: "other", name: "Other", items: editableMenu.filter((item) => !knownCats.has(item.cat)) },
                    ].filter((group) => group.items.length > 0);
                    const included = draft.filter((line) => line.included);
                    const editedTotal = included.reduce((sum, line) => sum + Number(line.qty) * Number(line.price), 0);
                    return (
                      <section className="mt-3 rounded-xl border border-green-200 bg-green-50/60 p-3" aria-label="Edit pending order">
                        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-semibold text-green-950">Order options</h3>
                            <p className="text-xs text-green-800/70">Omit unavailable lines, change quantities, or swap an item before accepting.</p>
                          </div>
                          <div className="flex items-center gap-2">
                            {o.stockShortages?.length > 0 && (
                              <button type="button" onClick={() => omitShortageItems(o)} className="rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100">
                                Omit shortage items
                              </button>
                            )}
                            <div className="text-right text-xs text-green-800/70">
                              <div>Included total</div>
                              <div className="text-sm font-semibold text-amber-600">{rupee(editedTotal)}</div>
                            </div>
                          </div>
                        </div>
                        <div className="space-y-2">
                          {draft.map((line, index) => {
                            const selected = menu.find((item) => item.id === line.id);
                            // One line per item: a swap target already used by another line is hidden
                            // (change that line's quantity instead), so each line keeps its own price.
                            const usedElsewhere = new Set(draft.filter((_, other) => other !== index).map((other) => other.id));
                            const lineSwapGroups = swapGroups
                              .map((group) => ({ ...group, items: group.items.filter((item) => !usedElsewhere.has(item.id)) }))
                              .filter((group) => group.items.length > 0);
                            const step = Number(selected?.step) || 1;
                            const minQty = Number(selected?.minQty) || 1;
                            return (
                              <div key={`${line.originalId}-${index}`} className={`rounded-lg border p-2.5 ${line.included ? "border-green-200 bg-white" : "border-stone-200 bg-stone-50 opacity-70"}`}>
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex min-w-0 items-center gap-1.5">
                                      <span className="truncate text-sm font-medium text-green-950">{line.name}</span>
                                      <SnackTypeBadge category={selected?.cat ?? line.category} />
                                    </div>
                                    <div className="text-xs text-green-800/60">{rupee(Number(line.price))} each · {rupee(Number(line.price) * Number(line.qty))}</div>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => patchDraftLine(o.id, index, (current) => ({ ...current, included: !current.included }))}
                                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium ${line.included ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-stone-300 bg-white text-stone-600"}`}
                                    >
                                      {line.included ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                                      {line.included ? "Include" : "Omit"}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => patchDraftLine(o.id, index, (current) => ({ ...current, swapOpen: !current.swapOpen }))}
                                      className="inline-flex items-center gap-1 rounded-lg border border-green-300 bg-white px-2 py-1.5 text-xs font-medium text-green-800 hover:bg-green-50"
                                    >
                                      <ArrowLeftRight className="h-3.5 w-3.5" /> Swap
                                    </button>
                                  </div>
                                </div>
                                {line.swapOpen && (
                                  <select
                                    value={line.id}
                                    onChange={(event) => swapDraftItem(o.id, index, event.target.value)}
                                    className="mt-2 w-full rounded-lg border border-green-200 bg-white px-2.5 py-2 text-sm text-green-950 focus:outline-none focus:ring-2 focus:ring-amber-300"
                                  >
                                    {lineSwapGroups.map((group) => (
                                      <optgroup key={group.id} label={group.name}>
                                        {group.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                                      </optgroup>
                                    ))}
                                  </select>
                                )}
                                <div className="mt-2 flex items-center justify-between gap-3">
                                  <span className="text-xs text-green-800/60">Quantity {selected?.unit ? `· ${selected.unit}` : ""}</span>
                                  <div className="flex items-center gap-2">
                                    <button type="button" onClick={() => adjustDraftQty(o.id, index, -1)} disabled={Number(line.qty) <= minQty} className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-green-200 bg-white text-green-800 disabled:opacity-40"><Minus className="h-3.5 w-3.5" /></button>
                                    <span className="min-w-10 text-center text-sm font-semibold text-green-950">{line.qty}</span>
                                    <button type="button" onClick={() => adjustDraftQty(o.id, index, 1)} className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-green-200 bg-white text-green-800"><Plus className="h-3.5 w-3.5" /></button>
                                    {step !== 1 && <span className="text-[10px] text-green-800/50">step {step}</span>}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-green-200 pt-3">
                          <p className="max-w-md text-xs text-green-800/60">This saves the included lines, recalculates the total and accepts them in one step. Like Accept, it deducts only the fried/frozen stock on hand (never below zero); any shortage stays a production reminder. Omitted lines are not deducted.</p>
                          <button
                            type="button"
                            onClick={() => handleAcceptEditedOrder(o)}
                            disabled={!included.length || editedAcceptPending[o.id]}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-green-800 px-3 py-2 text-sm font-semibold text-white hover:bg-green-900 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Check className="h-4 w-4" /> {editedAcceptPending[o.id] ? "Accepting…" : "Accept included items"}
                          </button>
                        </div>
                      </section>
                    );
                  })()}
                  {o.status === "pending" && o.stockShortages?.length > 0 && (
                    <section aria-label="Stock shortages" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                      <h3 className="font-semibold">Production needed</h3>
                      {o.stockShortages.map(s => (
                        <div key={s.stockGroupId} className="mt-2 break-words">
                          <div className="font-medium">{s.name}</div>
                          <div>Available: {s.available} · Required: {s.required} · Shortage: {s.shortage}</div>
                        </div>
                      ))}
                      <p className="mt-2">Prepare the remaining items or decline the order. Fried/frozen variants share stock.</p>
                      <p className="mt-1 text-xs">Based on current stock for this order only; other pending orders do not reserve stock. Refresh to check the latest counts.</p>
                    </section>
                  )}
                  {o.customer.notes && <div className="text-xs text-green-800/50 italic mt-2 break-all">Note: {o.customer.notes}</div>}
                  <div className="flex flex-wrap gap-3 justify-between items-center mt-3 pt-3 border-t border-green-100">
                    <span className="font-semibold text-amber-600">{rupee(o.total)}</span>
                    <div className="flex flex-wrap justify-end gap-2">
                      {(o.status === "accepted" || o.status === "completed") && (
                        <button
                          onClick={() => shareInvoiceOnWhatsApp(o.id, o.customer.phone, o.invoiceShareToken)}
                          disabled={!o.invoiceShareToken}
                          title={!o.invoiceShareToken ? "Invoice sharing token unavailable" : undefined}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <Share2 className="w-3.5 h-3.5" /> Share on WhatsApp
                        </button>
                      )}
                      {o.status === "pending" && (
                        <>
                          <button
                            onClick={() => setOrderStatus(o.id, "declined")}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-red-300 text-red-600 hover:bg-red-50"
                          >
                            <X className="w-3.5 h-3.5" /> Decline
                          </button>
                          <button
                            onClick={() => setOrderStatus(o.id, "accepted")}
                            className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium bg-amber-400 text-green-950 hover:bg-amber-300"
                          >
                            <Check className="w-3.5 h-3.5" /> {expandedOrders[o.id] ? "Accept full order" : "Accept"}
                          </button>
                        </>
                      )}
                      {o.status === "declined" && (
                        <button
                          type="button"
                          onClick={() => reopenDeclinedOrder(o)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        >
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Move to pending
                        </button>
                      )}
                      {o.status === "accepted" && (
                        <button
                          onClick={() => {
                            if (window.confirm(`Decline this accepted order because it was wrong?\n\n${o.customer.name} · ${o.id} · ${rupee(o.total)}\n\nAny fried/frozen stock deducted for it is put back. It is not counted in Sales.`)) {
                              setOrderStatus(o.id, "declined");
                            }
                          }}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-red-300 text-red-600 hover:bg-red-50"
                        >
                          <X className="w-3.5 h-3.5" /> Decline
                        </button>
                      )}
                      {o.status === "accepted" && (
                        <button
                          onClick={() => setOrderStatus(o.id, "completed")}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium bg-sky-100 text-sky-700 hover:bg-sky-200"
                        >
                          <Package className="w-3.5 h-3.5" /> Mark completed
                        </button>
                      )}
                      {o.status === "completed" && (
                        <button
                          onClick={() => deleteCompletedOrder(o)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-red-300 text-red-600 bg-red-50 hover:bg-red-100"
                          title="Permanently delete this completed order"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {section === "invoices" && (() => {
          const invoiceSource = allInvoiceOrders
            .filter((o) => (o.status === "accepted" || o.status === "completed") && inRange(o))
            .sort((a, b) => b.createdAt - a.createdAt);

          // Search filter by order id or invoice id
          const q = invSearch.trim().toLowerCase();
          const searched = q
            ? invoiceSource.filter(
                (o) => (o.id || "").toLowerCase().includes(q) || (o.invoiceId || "").toLowerCase().includes(q)
              )
            : invoiceSource;

          // Group by day (calendar date)
          const byDay = new Map();
          searched.forEach((o) => {
            const key = indiaRangeBounds('day', o.createdAt).start;
            if (!byDay.has(key)) byDay.set(key, []);
            byDay.get(key).push(o);
          });
          const days = Array.from(byDay.entries()).sort((a, b) => b[0] - a[0]);

          // Group by week (Mon-Sun)
          const byWeek = new Map();
          searched.forEach((o) => {
            const key = indiaRangeBounds('week', o.createdAt).start;
            if (!byWeek.has(key)) byWeek.set(key, []);
            byWeek.get(key).push(o);
          });
          const weeks = Array.from(byWeek.entries()).sort((a, b) => b[0] - a[0]);

// Default view: flat list of all invoices sorted newest-first.
          // Toggling "By day"/"By week" groups them; toggling the active one
          // again returns to the flat "recent" list.
          const groups = invoiceGroup === "day" ? days : invoiceGroup === "week" ? weeks : null;
          const label = invoiceGroup === "day" ? fmtDate : weekLabel;

          const toggleGroup = (g) => {
            setInvoiceGroup((cur) => (cur === g ? "recent" : g));
          };

          return (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h2 className="text-green-950 text-lg font-semibold" style={{ fontFamily: "var(--font-serif)" }}>Invoices</h2>
<p className="text-green-800/50 text-xs mt-0.5">
                    {searched.length} accepted or completed {searched.length === 1 ? "order" : "orders"} &middot; {invoiceGroup === "day" ? "grouped by day" : invoiceGroup === "week" ? "grouped by week" : "newest first"}
                  </p>
                </div>
<div className="flex flex-wrap items-center gap-2">
                  {RangeFilter}
                  <div className="flex gap-2">
{[
                      { id: "day", label: "By day" },
                      { id: "week", label: "By week" },
                    ].map((g) => (
                      <button
                        key={g.id}
                        onClick={() => toggleGroup(g.id)}
                        className={`px-3.5 py-2 rounded-lg text-sm font-medium border ${
                          invoiceGroup === g.id ? "bg-amber-400 text-green-950 border-amber-400" : "border-green-300 bg-white text-green-800"
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                  {/* Storage-free invoice batches + Google Sheets sync */}
                  <div className="flex flex-wrap gap-2">
                    {invoiceBatchInfo.totalBatches === 0 ? (
                      <span className="px-3.5 py-2 rounded-lg text-sm border border-green-200 bg-white text-green-800/50">
                        No accepted invoice batches
                      </span>
                    ) : Array.from({ length: invoiceBatchInfo.totalBatches }, (_, index) => index + 1).map((page) => (
                      <button
                        key={page}
                        disabled={downloadingBatch !== null}
                        onClick={async () => {
                          setDownloadingBatch(page);
                          try {
                            await downloadInvoiceBatch(page);
                          } catch (err) {
                            alert(err.message || "Invoice batch download failed.");
                          } finally {
                            setDownloadingBatch(null);
                          }
                        }}
                        title={`Download up to ${invoiceBatchInfo.batchSize} accepted invoices`}
                        className="px-3.5 py-2 rounded-lg text-sm font-semibold border border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5 inline -mt-0.5 mr-1" />
                        {downloadingBatch === page ? "Preparing..." : `Batch ${page} of ${invoiceBatchInfo.totalBatches}`}
                      </button>
                    ))}
                    <button
                      onClick={async () => {
                        try {
                          const { appended, alreadyPresent = 0 } = await syncToSheets();
                          alert(`Added ${appended} new order(s) to Google Sheets.${alreadyPresent ? ` ${alreadyPresent} already existed and were not duplicated.` : ""}`);
                        } catch (err) {
                          alert(err.message || "Sync to Google Sheets failed.");
                        }
                      }}
                      title="Add one row per completed, paid order (totals only, no line items) to the Google Sheet"
                      className="px-3.5 py-2 rounded-lg text-sm font-semibold border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    >
                      <Share2 className="w-3.5 h-3.5 inline -mt-0.5 mr-1" /> Sync to Sheets
                    </button>
                    {(() => {
                      const eligible = allInvoiceOrders.filter(
                        (o) => o.status === "completed" && o.paymentStatus === "paid" && o.syncedAt
                      );
                      if (eligible.length === 0) return null;
                      return (
                        <button
                          onClick={async () => {
                            if (
                              !confirm(
                                `Permanently delete ${eligible.length} paid & synced invoice${eligible.length === 1 ? "" : "s"} from the database?\n\nThese are already recorded in your Google Sheet — this only frees up database storage, it doesn't touch the sheet. Sales totals are kept. Customers' invoice links for these orders will stop working.`
                              )
                            )
                              return;
                            await deletePaidSynced();
                          }}
                          title="Permanently delete paid, already-synced invoices to free up database storage"
                          className="px-3.5 py-2 rounded-lg text-sm font-semibold border border-red-300 bg-red-50 text-red-700 hover:bg-red-100"
                        >
                          <Trash2 className="w-3.5 h-3.5 inline -mt-0.5 mr-1" /> Delete paid & synced ({eligible.length})
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Sub-tabs: List | Payments */}
              <div className="flex gap-1 mb-4 border-b border-green-200">
                {[
                  { id: "list", label: "Invoice list" },
                  { id: "payments", label: "Payments" },
                ].map((s) => (
                  <button
                    key={s.id}
                    onClick={() => setInvSub(s.id)}
                    className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
                      invSub === s.id ? "border-amber-400 text-amber-600" : "border-transparent text-green-800/60 hover:text-green-950"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {invSub === "payments" ? (
                <PaymentsView />
              ) : (
                <>
                  {/* Search box */}
                  <div className="relative mb-4 max-w-sm">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-green-800/40" />
                    <input
                      type="text"
                      value={invSearch}
                      onChange={(e) => setInvSearch(e.target.value)}
                      placeholder="Search by order ID or invoice ID…"
                      className="w-full bg-white border border-green-300 rounded-lg pl-9 pr-3 py-2 text-sm text-green-950 placeholder-green-800/40 focus:outline-none focus:ring-2 focus:ring-amber-400"
                    />
                  </div>

{((invoiceGroup !== "recent" && groups.length === 0) || (invoiceGroup === "recent" && searched.length === 0)) && (
                    <div className="text-center py-16 text-green-800/50">
                      <FileText className="w-8 h-8 mx-auto mb-2 opacity-50" />
                      {q || invRange !== "all" ? "No invoices match your filters." : "No accepted or completed orders yet."}
                    </div>
                  )}

                  {invoiceGroup === "recent" ? (
                    <div className="space-y-3">
                      {searched.map((o) => (
                        <div key={o.id} className="border border-green-200 bg-white rounded-xl p-4 shadow-sm">
                          <div className="flex flex-wrap justify-between gap-2 items-start mb-3">
                            <div>
                              <div className="font-mono text-xs text-amber-600">{o.invoiceId || o.id}</div>
                              <div className="font-mono text-xs text-green-800/50 mt-0.5">{o.id}</div>
                              <div className="text-green-950 font-semibold mt-1">{o.customer.name}</div>
                              <div className="flex items-center gap-1.5 text-green-800/70 text-xs mt-0.5">
                                <Phone className="w-3 h-3" /> {o.customer.phone}
                                <span className="ml-2 px-1.5 py-0.5 rounded bg-green-100 text-green-800">{o.customer.mode}</span>
                              </div>
                              <div className="text-green-800/60 text-xs mt-0.5">Ordered: {formatIndiaDateTime(o.createdAt)}</div>
                            </div>
                            <div className="text-right">
                              <StatusPill status={o.status} />
                              <div className="font-semibold text-amber-600 mt-2">{rupee(o.total)}</div>
                            </div>
                          </div>
<div className="border-t border-green-100 pt-3 space-y-1">
                            {o.items.map((i) => (
                              <div key={i.id} className="flex justify-between text-sm text-green-900">
                                <span>{i.name} × {i.qty}</span>
                                <span>{rupee(i.price * i.qty)}</span>
                              </div>
                            ))}
                          </div>
                          <div className="flex flex-wrap justify-end gap-2 mt-3 pt-3 border-t border-green-100">
                            <button
                              onClick={() => shareInvoiceOnWhatsApp(o.id, o.customer.phone, o.invoiceShareToken)}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-green-300 text-green-800 hover:bg-green-50"
                            >
                              <Share2 className="w-3.5 h-3.5" /> Share on WhatsApp
                            </button>
                            <button
                              onClick={() => downloadInvoice(o.id)}
                              className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-amber-300 text-amber-700 hover:bg-amber-50"
                            >
                              <Download className="w-3.5 h-3.5" /> Download PDF
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-6">
                      {groups.map(([key, list]) => {
                        const groupTotal = list.reduce((s, o) => s + o.total, 0);
                        return (
                          <div key={key}>
                            <div className="flex items-center justify-between mb-2">
                              <h3 className="text-amber-600 text-sm uppercase tracking-widest">{label(key)}</h3>
                              <span className="text-xs text-green-800/60">
                                {list.length} {list.length === 1 ? "invoice" : "invoices"} &middot; {rupee(groupTotal)}
                              </span>
                            </div>
                            <div className="space-y-3">
                              {list.map((o) => (
                                <div key={o.id} className="border border-green-200 bg-white rounded-xl p-4 shadow-sm">
                                  <div className="flex flex-wrap justify-between gap-2 items-start mb-3">
                                    <div>
                                      <div className="font-mono text-xs text-amber-600">{o.invoiceId || o.id}</div>
                                      <div className="font-mono text-xs text-green-800/50 mt-0.5">{o.id}</div>
                                      <div className="text-green-950 font-semibold mt-1">{o.customer.name}</div>
                                      <div className="flex items-center gap-1.5 text-green-800/70 text-xs mt-0.5">
                                        <Phone className="w-3 h-3" /> {o.customer.phone}
                                        <span className="ml-2 px-1.5 py-0.5 rounded bg-green-100 text-green-800">{o.customer.mode}</span>
                                      </div>
                                      <div className="text-green-800/60 text-xs mt-0.5">Ordered: {formatIndiaDateTime(o.createdAt)}</div>
                                    </div>
                                    <div className="text-right">
                                      <StatusPill status={o.status} />
                                      <div className="font-semibold text-amber-600 mt-2">{rupee(o.total)}</div>
                                    </div>
                                  </div>
<div className="border-t border-green-100 pt-3 space-y-1">
                                    {o.items.map((i) => (
                                      <div key={i.id} className="flex justify-between text-sm text-green-900">
                                        <span>{i.name} × {i.qty}</span>
                                        <span>{rupee(i.price * i.qty)}</span>
                                      </div>
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap justify-end gap-2 mt-3 pt-3 border-t border-green-100">
                                    <button
                                      onClick={() => shareInvoiceOnWhatsApp(o.id, o.customer.phone, o.invoiceShareToken)}
                                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-green-300 text-green-800 hover:bg-green-50"
                                    >
                                      <Share2 className="w-3.5 h-3.5" /> Share on WhatsApp
                                    </button>
                                    <button
                                      onClick={() => downloadInvoice(o.id)}
                                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg text-sm font-medium border border-amber-300 text-amber-700 hover:bg-amber-50"
                                    >
                                      <Download className="w-3.5 h-3.5" /> Download PDF
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}


        {section === "items" && (
          <ItemsManager onChanged={refreshAll} onGoToInventory={() => selectPrimarySection("inventory")} />
        )}

        {section === "inventory" && (
          <div className="space-y-6">
            {CATS.map((c) => (
              <div key={c.id}>
                <h3 className="text-amber-600 text-sm uppercase tracking-widest mb-2">{c.name}</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {menu.filter((m) => m.cat === c.id).map((item) => {
                    const available = inventory[item.id]?.available !== false;
                    const isDraft = inventory[item.id]?.isDraft === true || item.isDraft === true;
                    const currentPrice = inventory[item.id]?.price ?? item.price;
                    const priceD = priceDraft[item.id];
                    const stockGroupId = inventory[item.id]?.stockGroupId || item.id;
                    const stockD = stockDraft[stockGroupId];
                    return (
                      <div key={item.id} data-testid={`inventory-${item.id}`} className="border border-green-200 bg-white rounded-lg px-3.5 py-2.5 shadow-sm">
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div>
                            <h3 className="text-sm text-green-950">{item.name}</h3>
                            <div className="text-xs text-green-800/50">{item.unit}</div>
                            {isDraft && <span className="mt-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Unpublished</span>}
                          </div>
                          <button
                            onClick={() => toggleAvailability(item.id)}
                            disabled={isDraft && (!(Number(currentPrice) > 0) || available)}
                            aria-label={`${available ? "Pause production for" : "Make production available"} ${item.name}`}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors shrink-0 ${
                              available ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-600"
                            } disabled:cursor-not-allowed disabled:opacity-40`}
                          >
                            {available ? "Production available" : "Production paused"}
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1">
                            <span className="text-xs text-green-800/60">₹</span>
                            <input
                              type="number"
                              min="0"
                              step="0.5"
                              placeholder="Price"
                              value={priceD ?? currentPrice}
                              onChange={(e) => setPriceDraft((d) => ({ ...d, [item.id]: e.target.value }))}
                              onKeyDown={(e) => { if (e.key === "Enter") savePrice(item.id); }}
                              className="w-20 bg-green-50 border border-green-300 rounded-lg px-2 py-1.5 text-sm text-green-950 focus:outline-none focus:ring-2 focus:ring-amber-400"
                            />
                            <button
                              onClick={() => savePrice(item.id)}
                              disabled={priceD === undefined || priceD === ""}
                              aria-label="Save price"
                              className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold bg-green-100 text-green-800 hover:bg-green-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              title="Save price"
                            >
                              <Save className="w-3 h-3" />
                            </button>
                          </div>
                          {item.cat !== "mains" && <div className="flex items-center gap-1">
                            <span className="text-xs text-green-800/60">Shared stock</span>
                            <input
                              type="number"
                              min="0"
                              step="1"
                              placeholder="Stock"
                              value={stockD ?? Math.floor(Number(inventory[item.id]?.stock ?? 0))}
                              onChange={(e) => { if (/^\d*$/.test(e.target.value)) setStockDraft((d) => ({ ...d, [stockGroupId]: e.target.value })); }}
                              onKeyDown={(e) => { if (e.key === "Enter") saveStock(item.id); }}
                              className="w-20 bg-green-50 border border-green-300 rounded-lg px-2 py-1.5 text-sm text-green-950 focus:outline-none focus:ring-2 focus:ring-amber-400"
                            />
                            <button
                              onClick={() => saveStock(item.id)}
                              disabled={stockD === undefined || stockD === ""}
                              className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-xs font-semibold bg-green-100 text-green-800 hover:bg-green-200 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                              title="Save stock"
                            >
                              <Save className="w-3 h-3" />
                            </button>
                          </div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            <p className="text-xs text-green-800/50">
              Stock is a production count shared by matching fried and frozen snacks. Accepting an order deducts its fried/frozen quantities (never below zero); declining an accepted order puts the deducted amount back. Prices remain separate for each item.
            </p>
          </div>
        )}

        {section === "sales" && (() => {
          const sold = allInvoiceOrders.filter((o) => o.status === "completed" && inRange(o));

          // Range label for the stat section
          const rangeLabel = invRange === "all"
            ? "all time"
            : (() => {
                const { start, end } = rangeBounds(invRange, invRefDate);
                return `${fmtDate(start)} – ${fmtDate(end)}`;
              })();

          // Aggregate items sold within the range
          const itemQty = {};
          sold.forEach((o) => {
            (o.items || []).forEach((i) => {
              itemQty[i.name] = (itemQty[i.name] || 0) + i.qty;
            });
          });

          // Orders and revenue come from the permanent daily totals, so deleting
          // old paid + synced orders never shrinks reported sales.
          const summaryRows = summaryInRange(salesSummary, invRange, invRefDate);
          const { orders: periodOrders, revenue: periodRevenue } = summaryTotals(summaryRows);
          const topItems = Object.entries(itemQty)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10);

          // Group the daily totals by day or by week for the breakdown panel.
          const periods = groupSummary(summaryRows, salesGroup);
          const periodLabel = (key) => (salesGroup === "day" ? fmtDate(key) : weekLabel(key));

          const statCard = (label, value, sub) => (
            <div className="bg-white border border-green-200 rounded-xl p-4 shadow-sm">
              <div className="text-xs text-green-800/50 uppercase tracking-widest">{label}</div>
              <div className="text-2xl font-bold text-green-950 mt-1">{value}</div>
              {sub && <div className="text-xs text-green-800/60 mt-1">{sub}</div>}
            </div>
          );

          return (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div>
                  <h2 className="text-green-950 text-lg font-semibold" style={{ fontFamily: "var(--font-serif)" }}>Sales</h2>
<p className="text-green-800/50 text-xs mt-0.5">
                    Based on completed orders &middot; {rangeLabel}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {RangeFilter}
                  <div className="flex gap-2">
                    {[
                      { id: "day", label: "By day" },
                      { id: "week", label: "By week" },
                    ].map((g) => (
                      <button
                        key={g.id}
                        onClick={() => setSalesGroup(g.id)}
                        className={`px-3.5 py-2 rounded-lg text-sm font-medium border ${
                          salesGroup === g.id ? "bg-amber-400 text-green-950 border-amber-400" : "border-green-300 bg-white text-green-800"
                        }`}
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <section className="bg-white border border-green-200 rounded-xl p-4 mb-6 shadow-sm" aria-label="Payment QR preview">
                <h3 className="text-green-950 font-semibold">Current payment QR — read-only</h3>
                <p className="text-green-800 text-sm mt-1 mb-3">This is the QR linked in customer WhatsApp messages. Staff cannot change it.</p>
                {qrPreviewFailed ? (
                  <p role="alert" className="text-red-700 text-sm">QR preview could not load. Refresh the page to try again; verify payment details before sharing.</p>
                ) : (
                  <img src={PAYMENT_QR_PATH} alt="Current payment QR" className="w-full max-w-64 h-auto rounded-lg" onError={() => setQrPreviewFailed(true)} />
                )}
              </section>

<div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                    {statCard("Orders", periodOrders)}
                    {statCard("Revenue", rupee(periodRevenue))}
                    {statCard("Paid", rupee(sold.filter((o) => o.paymentStatus === "paid").reduce((s, o) => s + (o.total || 0), 0)))}
                    {statCard("Unpaid", rupee(sold.filter((o) => o.paymentStatus !== "paid").reduce((s, o) => s + (o.total || 0), 0)))}
                  </div>
                  <p className="-mt-4 mb-6 text-xs text-green-800/60">
                    Orders and revenue are permanent daily totals. Paid, unpaid and items sold include only completed orders not yet deleted.
                  </p>

                  <div className="bg-white border border-green-200 rounded-xl p-4 shadow-sm">
                    <h3 className="text-amber-600 text-sm uppercase tracking-widest mb-3">Items sold ({rangeLabel})</h3>
                    {topItems.length === 0 && <p className="text-green-800/50 text-sm">No completed orders in this range.</p>}
                    <div className="space-y-2">
                      {topItems.map(([name, qty]) => (
                        <div key={name} className="flex items-center justify-between text-sm">
                          <span className="text-green-950">{name}</span>
                          <span className="text-green-800/70">{qty} sold</span>
                        </div>
                      ))}
                    </div>
                  </div>

<div className="bg-white border border-green-200 rounded-xl p-4 shadow-sm mt-6">
                    <h3 className="text-amber-600 text-sm uppercase tracking-widest mb-3">
                      {salesGroup === "day" ? "Sales by day" : "Sales by week"} ({rangeLabel})
                    </h3>
                    {periods.length === 0 && <p className="text-green-800/50 text-sm">No completed orders in this range.</p>}
                    <div className="space-y-3">
                      {periods.map(([key, totals]) => {
                        return (
                          <div key={key} className="border-b border-green-100 pb-2 last:border-0">
                            <div className="flex items-center justify-between text-sm">
<span className="text-green-950">{periodLabel(key)}</span>
<span className="text-green-800/70">{totals.orders} {totals.orders === 1 ? "order" : "orders"} · {rupee(totals.revenue)}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
            </div>
          );
        })()}
      </main>
      </div>
    </div>
  );
}
