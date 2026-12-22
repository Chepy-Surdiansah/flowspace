import "./main.ts";
import { supabase } from "./supabase.ts";

type Role = "user" | "admin";
type ActivityStatus = "completed" | "in-progress" | "scheduled";

interface Profile {
  full_name: string | null;
  role: Role;
  status: string;
}
interface UserRow {
  id: string;
  full_name: string | null;
  email: string | null;
  role: string;
  status: string;
}
interface ActivityRow {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  status: string;
  priority?: string | null;
  due_date: string | null;
  created_at: string;
}

const REQUIRED_ROLE: Role = "admin";
const ACTIVITY_LIMIT = 1000;

const statusLabels: Record<string, string> = {
  completed: "Selesai",
  "in-progress": "Berjalan",
  scheduled: "Terjadwal"
};
const statusClasses: Record<string, string> = {
  completed: "success",
  "in-progress": "warning",
  scheduled: "info"
};
const priorityLabels: Record<string, string> = {
  low: "Rendah",
  medium: "Sedang",
  high: "Tinggi",
  urgent: "Mendesak"
};
const priorityClasses: Record<string, string> = {
  low: "neutral",
  medium: "info",
  high: "warning",
  urgent: "danger"
};
const accountStatusLabels: Record<string, string> = {
  active: "Aktif",
  pending: "Tertunda",
  inactive: "Nonaktif",
  suspended: "Ditangguhkan"
};
const accountStatusClasses: Record<string, string> = {
  active: "success",
  pending: "warning",
  inactive: "neutral",
  suspended: "danger"
};

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const userTableBody = $<HTMLElement>("#admin-user-body");
const activityTableBody = $<HTMLElement>("#admin-activity-body");
const userEmpty = $<HTMLElement>("#admin-user-empty");
const activityEmpty = $<HTMLElement>("#admin-activity-empty");
const adminMessage = $<HTMLElement>("#admin-message");
const searchInput = $<HTMLInputElement>("#admin-activity-search");
const statusFilter = $<HTMLSelectElement>("#admin-activity-status");

let users: UserRow[] = [];
let activities: ActivityRow[] = [];
let ownerNames = new Map<string, string>();
let supportsPriority = true;
let currentAdminId = "";
let editingId: string | null = null;
let myActivities: ActivityRow[] = [];
let isSaving = false;

function showMessage(text: string, error = true): void {
  if (!adminMessage) return;
  adminMessage.textContent = text;
  adminMessage.className = error ? "form-message error" : "form-message success";
}

function setStat(key: string, value: string, hint: string): void {
  const card = document.querySelector<HTMLElement>(`[data-stat="${key}"]`);
  if (!card) return;
  const strong = card.querySelector("strong");
  const small = card.querySelector("small");
  if (strong) strong.textContent = value;
  if (small) small.textContent = hint;
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  const date = value.length <= 10 ? new Date(`${value}T00:00:00`) : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric", month: "short", year: "numeric"
  }).format(date);
}

function badge(text: string, cls: string): HTMLSpanElement {
  const el = document.createElement("span");
  el.className = `badge ${cls}`;
  el.textContent = text;
  return el;
}

function cell(content: string | Node, className?: string): HTMLTableCellElement {
  const td = document.createElement("td");
  if (className) td.className = className;
  if (typeof content === "string") td.textContent = content;
  else td.append(content);
  return td;
}

function displayName(user: Pick<UserRow, "full_name" | "email">): string {
  return user.full_name?.trim() || user.email?.split("@")[0] || "Tanpa nama";
}

/**
 * Kolom `email` (profiles) dan `priority` (activities) bersifat opsional di
 * skema. Jika kolom belum ada (kode Postgres 42703), query diulang tanpa kolom itu.
 */
function isMissingColumn(error: { code?: string } | null): boolean {
  return error?.code === "42703";
}

async function fetchUsers(): Promise<UserRow[]> {
  const full = await supabase
    .from("profiles")
    .select("id, full_name, email, role, status")
    .order("full_name", { ascending: true });
  if (!full.error) return (full.data ?? []) as UserRow[];
  if (!isMissingColumn(full.error)) throw full.error;

  const basic = await supabase
    .from("profiles")
    .select("id, full_name, role, status")
    .order("full_name", { ascending: true });
  if (basic.error) throw basic.error;
  return (basic.data ?? []).map(row => ({ ...row, email: null })) as UserRow[];
}

async function fetchActivities(): Promise<ActivityRow[]> {
  const full = await supabase
    .from("activities")
    .select("id, user_id, title, description, status, priority, due_date, created_at")
    .order("created_at", { ascending: false })
    .limit(ACTIVITY_LIMIT);
  if (!full.error) return (full.data ?? []) as ActivityRow[];
  if (!isMissingColumn(full.error)) throw full.error;
  supportsPriority = false;

  const basic = await supabase
    .from("activities")
    .select("id, user_id, title, description, status, due_date, created_at")
    .order("created_at", { ascending: false })
    .limit(ACTIVITY_LIMIT);
  if (basic.error) throw basic.error;
  return (basic.data ?? []) as ActivityRow[];
}

async function fetchMyActivities(): Promise<ActivityRow[]> {
  const columns = supportsPriority
    ? "id, user_id, title, description, status, priority, due_date, created_at"
    : "id, user_id, title, description, status, due_date, created_at";
  const { data, error } = await supabase
    .from("activities")
    .select(columns)
    .eq("user_id", currentAdminId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as unknown as ActivityRow[];
}

async function countActivities(sinceIso?: string): Promise<number> {
  let query = supabase.from("activities").select("id", { count: "exact", head: true });
  if (sinceIso) query = query.gte("created_at", sinceIso);
  const { count, error } = await query;
  if (error) throw error;
  return count ?? 0;
}

function statusButton(user: UserRow): HTMLElement | string {
  if (user.role !== "user") return "—";
  const activate = user.status !== "active";
  const button = document.createElement("button");
  button.type = "button";
  button.className = `btn btn-small ${activate ? "btn-primary" : "btn-secondary"}`;
  button.textContent = activate ? "Aktifkan" : "Nonaktifkan";
  button.addEventListener("click", async () => {
    if (!activate && !window.confirm(`Nonaktifkan akun ${displayName(user)}?`)) return;
    button.disabled = true;
    const { error } = await supabase.rpc("set_user_status", { p_user: user.id, p_active: activate });
    if (error) {
      console.error("Set user status error:", error);
      showMessage("Status akun gagal diubah. Pastikan supabase/user-status.sql sudah dijalankan.", true);
      button.disabled = false;
      return;
    }
    window.location.reload();
  });
  return button;
}

function renderUsers(): void {
  if (!userTableBody) return;
  userTableBody.replaceChildren();

  const counts = new Map<string, number>();
  activities.forEach(a => counts.set(a.user_id, (counts.get(a.user_id) ?? 0) + 1));

  users.forEach(user => {
    const row = document.createElement("tr");
    const name = document.createElement("strong");
    name.textContent = displayName(user);
    row.append(
      cell(name),
      cell(user.email ?? "—"),
      cell(user.role === "admin" ? "Admin" : "User"),
      cell(badge(
        accountStatusLabels[user.status] ?? user.status,
        accountStatusClasses[user.status] ?? "neutral"
      )),
      cell(String(counts.get(user.id) ?? 0)),
      cell(statusButton(user))
    );
    userTableBody.append(row);
  });
  if (userEmpty) userEmpty.hidden = users.length > 0;
}

function filteredActivities(): ActivityRow[] {
  const keyword = (searchInput?.value ?? "").trim().toLowerCase();
  const status = statusFilter?.value ?? "";
  return activities.filter(a => {
    if (status && a.status !== status) return false;
    if (!keyword) return true;
    const owner = ownerNames.get(a.user_id) ?? "";
    return [owner, a.title, a.description ?? ""].some(v => v.toLowerCase().includes(keyword));
  });
}

function renderActivities(): void {
  if (!activityTableBody) return;
  activityTableBody.replaceChildren();

  const list = filteredActivities();

  list.forEach(a => {
    const row = document.createElement("tr");

    const owner = document.createElement("strong");
    owner.textContent = ownerNames.get(a.user_id) ?? "Pengguna tidak dikenal";

    const detail = document.createElement("div");
    detail.className = "admin-activity-text";
    const title = document.createElement("strong");
    title.textContent = a.title;
    detail.append(title);
    if (a.description) {
      const desc = document.createElement("small");
      desc.className = "muted";
      desc.textContent = a.description;
      detail.append(desc);
    }

    const priorityCell = a.priority
      ? badge(priorityLabels[a.priority] ?? a.priority, priorityClasses[a.priority] ?? "neutral")
      : "—";

    row.append(
      cell(owner),
      cell(detail, "admin-activity-cell"),
      cell(badge(statusLabels[a.status] ?? a.status, statusClasses[a.status] ?? "neutral")),
      cell(priorityCell),
      cell(formatDate(a.due_date)),
      cell(formatDate(a.created_at))
    );
    activityTableBody.append(row);
  });

  if (activityEmpty) {
    activityEmpty.hidden = list.length > 0;
    activityEmpty.textContent = activities.length
      ? "Tidak ada aktivitas yang cocok dengan filter."
      : "Belum ada aktivitas dari pengguna.";
  }
}

function renderMyActivities(): void {
  const body = $<HTMLElement>("#admin-my-body");
  const empty = $<HTMLElement>("#admin-my-empty");
  if (!body) return;
  body.replaceChildren();

  myActivities.forEach(a => {
    const row = document.createElement("tr");

    const detail = document.createElement("div");
    detail.className = "admin-activity-text";
    const title = document.createElement("strong");
    title.textContent = a.title;
    detail.append(title);
    if (a.description) {
      const desc = document.createElement("small");
      desc.className = "muted";
      desc.textContent = a.description;
      detail.append(desc);
    }

    const priorityCell = a.priority
      ? badge(priorityLabels[a.priority] ?? a.priority, priorityClasses[a.priority] ?? "neutral")
      : "—";

    row.append(
      cell(detail, "admin-activity-cell"),
      cell(badge(statusLabels[a.status] ?? a.status, statusClasses[a.status] ?? "neutral")),
      cell(priorityCell),
      cell(formatDate(a.due_date)),
      cell(actionButtons(a))
    );
    body.append(row);
  });

  if (empty) empty.hidden = myActivities.length > 0;
}

async function loadDashboard(): Promise<void> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  const [userRows, activityRows, totalActivities, todayActivities] = await Promise.all([
    fetchUsers(),
    fetchActivities(),
    countActivities(),
    countActivities(startOfToday.toISOString())
  ]);

  users = userRows;
  activities = activityRows;
  myActivities = await fetchMyActivities();
  ownerNames = new Map(users.map(u => [u.id, displayName(u)]));

  const activeUsers = users.filter(u => u.status === "active").length;
  setStat("total-users", String(users.length), "Akun terdaftar");
  setStat(
    "active-users", String(activeUsers),
    users.length ? `${Math.round(activeUsers / users.length * 100)}% dari total pengguna` : "Belum ada pengguna"
  );
  setStat("total-activities", String(totalActivities), "Seluruh aktivitas pengguna");
  setStat("today-activities", String(todayActivities), "Dibuat sejak 00.00");

  renderUsers();
  renderMyActivities();
  renderActivities();

  if (totalActivities > ACTIVITY_LIMIT) {
    showMessage(
      `Jumlah aktivitas per pengguna dan tabel monitoring dihitung dari ${ACTIVITY_LIMIT} aktivitas terbaru.`,
      false
    );
  }
}

searchInput?.addEventListener("input", renderActivities);
statusFilter?.addEventListener("change", renderActivities);

// ---------- Tambah / edit / hapus aktivitas (Admin) ----------
const modal = $<HTMLElement>("#admin-activity-modal");
const activityForm = $<HTMLFormElement>("#admin-activity-form");
const formTitle = $<HTMLElement>("#admin-form-title");
const titleInput = $<HTMLInputElement>("#admin-form-title-input");
const descriptionInput = $<HTMLTextAreaElement>("#admin-form-description");
const dateInput = $<HTMLInputElement>("#admin-form-date");
const statusSelect = $<HTMLSelectElement>("#admin-form-status");
const prioritySelect = $<HTMLSelectElement>("#admin-form-priority");
const priorityGroup = $<HTMLElement>("#admin-form-priority-group");
const formMessage = $<HTMLElement>("#admin-form-message");
const formSubmit = $<HTMLButtonElement>("#admin-form-submit");

function showFormMessage(text: string): void {
  if (!formMessage) return;
  formMessage.textContent = text;
  formMessage.className = text ? "form-message error" : "form-message";
}

function actionButtons(activity: ActivityRow): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "row-actions";

  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "btn btn-secondary btn-small";
  edit.textContent = "Edit";
  edit.setAttribute("aria-label", `Edit aktivitas ${activity.title}`);
  edit.addEventListener("click", () => openModal(activity));

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "btn btn-danger btn-small";
  remove.textContent = "Hapus";
  remove.setAttribute("aria-label", `Hapus aktivitas ${activity.title}`);
  remove.addEventListener("click", () => void deleteActivity(activity));

  wrap.append(edit, remove);
  return wrap;
}

function openModal(activity?: ActivityRow): void {
  if (!modal) return;
  editingId = activity?.id ?? null;
  if (formTitle) formTitle.textContent = activity ? "Edit Aktivitas" : "Tambah Aktivitas";
  if (formSubmit) formSubmit.textContent = activity ? "Simpan Perubahan" : "Simpan Aktivitas";

  if (titleInput) titleInput.value = activity?.title ?? "";
  if (descriptionInput) descriptionInput.value = activity?.description ?? "";
  if (dateInput) dateInput.value = (activity?.due_date ?? new Date().toISOString()).slice(0, 10);
  if (statusSelect) statusSelect.value = activity?.status ?? "scheduled";
  if (prioritySelect) prioritySelect.value = activity?.priority ?? "medium";
  if (priorityGroup) priorityGroup.hidden = !supportsPriority;

  showFormMessage("");
  modal.hidden = false;
  titleInput?.focus();
}

function closeModal(): void {
  if (modal) modal.hidden = true;
  editingId = null;
}

async function deleteActivity(activity: ActivityRow): Promise<void> {
  if (activity.user_id !== currentAdminId) return;
  if (!window.confirm(`Hapus aktivitas "${activity.title}"? Tindakan ini tidak bisa dibatalkan.`)) return;

  const { data, error } = await supabase.from("activities")
    .delete().eq("id", activity.id).eq("user_id", currentAdminId).select("id");
  if (error) {
    console.error("Admin delete activity error:", error);
    showMessage("Aktivitas gagal dihapus. Periksa koneksi atau izin database.");
    return;
  }
  if (!data || data.length === 0) {
    showMessage("Tidak ada aktivitas yang terhapus. Hanya aktivitas milik Anda sendiri yang bisa dihapus.");
    return;
  }
  showMessage("Aktivitas berhasil dihapus.", false);
  await loadDashboard();
}

$<HTMLButtonElement>("#admin-add-activity")?.addEventListener("click", () => openModal());
$<HTMLButtonElement>("#admin-close-modal")?.addEventListener("click", closeModal);
$<HTMLButtonElement>("#admin-cancel-modal")?.addEventListener("click", closeModal);
modal?.addEventListener("click", event => { if (event.target === modal) closeModal(); });
document.addEventListener("keydown", event => { if (event.key === "Escape") closeModal(); });

activityForm?.addEventListener("submit", async event => {
  event.preventDefault();
  if (isSaving) return;

  const title = titleInput?.value.trim() ?? "";
  const description = descriptionInput?.value.trim() ?? "";
  const date = dateInput?.value ?? "";
  const status = statusSelect?.value ?? "";

  if (!title || !date || !(status in statusLabels)) {
    showFormMessage("Lengkapi nama, tanggal, dan status aktivitas.");
    return;
  }

  const payload: Record<string, unknown> = {
    title,
    description,
    due_date: date,
    status,
    completed_at: status === "completed" ? new Date().toISOString() : null
  };
  if (supportsPriority && prioritySelect) payload.priority = prioritySelect.value;

  isSaving = true;
  if (formSubmit) formSubmit.disabled = true;
  const wasEditing = Boolean(editingId);
  try {
    if (editingId) {
      const { data, error } = await supabase.from("activities")
        .update(payload).eq("id", editingId).eq("user_id", currentAdminId).select("id");
      if (error) throw error;
      if (!data || data.length === 0) throw new Error("Tidak ada baris yang berubah (kemungkinan RLS)");
    } else {
      const { error } = await supabase.from("activities").insert({ ...payload, user_id: currentAdminId });
      if (error) throw error;
    }
    closeModal();
    showMessage(wasEditing ? "Aktivitas berhasil diperbarui." : "Aktivitas berhasil ditambahkan.", false);
    await loadDashboard();
  } catch (error) {
    console.error("Admin save activity error:", error);
    showFormMessage("Aktivitas gagal disimpan. Periksa koneksi dan data yang diisi.");
  } finally {
    isSaving = false;
    if (formSubmit) formSubmit.disabled = false;
  }
});

// ---------- Undangan admin lewat email ----------
const inviteForm = $<HTMLFormElement>("#admin-invite-form");
const inviteMessage = $<HTMLElement>("#admin-invite-message");

function showInviteMessage(text: string, error = false): void {
  if (!inviteMessage) return;
  inviteMessage.textContent = text;
  inviteMessage.className = error ? "form-message error" : "form-message success";
}

inviteForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $<HTMLInputElement>("#admin-invite-email")!;
  const button = $<HTMLButtonElement>("#admin-create-invite")!;
  button.disabled = true;
  showInviteMessage("Mengirim undangan...");
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const response = await fetch("/api/send-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify({ email: input.value.trim().toLowerCase() })
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    inviteForm.reset();
    showInviteMessage("Undangan terkirim. Berlaku 7 hari.");
  } catch (error) {
    console.error("Send invite error:", error);
    showInviteMessage("Undangan gagal dikirim. Periksa log Vercel dan variabel GMAIL.", true);
  } finally {
    button.disabled = false;
  }
});

async function initializeAdminDashboard(): Promise<void> {
  try {
    // 1. Harus sudah login
    const { data: authData, error: authError } = await supabase.auth.getSession();
    const user = authData.session?.user;
    if (authError || !user) {
      window.location.replace("/login.html");
      return;
    }

    // 2. Profil harus ada dan akun harus active
    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("full_name, role, status")
      .eq("id", user.id)
      .single<Profile>();
    if (profileError || !profile || profile.status !== "active") {
      await supabase.auth.signOut();
      window.location.replace("/login.html");
      return;
    }

    // 3. Role harus admin
    if (profile.role !== REQUIRED_ROLE) {
      window.location.replace("/user-dashboard.html");
      return;
    }

    currentAdminId = user.id;
    const name = profile.full_name?.trim() || user.email?.split("@")[0] || "Admin";
    document.querySelectorAll<HTMLElement>("[data-user-name]").forEach(el => el.textContent = name);
    document.querySelectorAll<HTMLElement>("[data-user-email]").forEach(el => el.textContent = user.email ?? "");
    document.querySelectorAll<HTMLElement>("[data-user-avatar]").forEach(el => el.textContent = name.charAt(0).toUpperCase());
    document.querySelectorAll<HTMLElement>("[data-user-firstname]").forEach(el => el.textContent = name.split(/\s+/)[0]);

    // 4. Data dibaca langsung dari Supabase; RLS yang membatasi akses sebenarnya
    await loadDashboard();
  } catch (error) {
    console.error("Admin dashboard initialization error:", error);
    showMessage("Dashboard admin gagal memuat data. Periksa koneksi, konfigurasi Supabase, dan kebijakan RLS.");
  }
}

void initializeAdminDashboard();
