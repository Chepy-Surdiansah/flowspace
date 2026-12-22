import "./main.ts";
import { supabase } from "./supabase.ts";

type Role = "user" | "admin";
type ActivityStatus = "completed" | "in-progress" | "scheduled";

interface Profile {
  full_name: string | null;
  role: Role;
  status: string;
}
interface DbActivity {
  id: string;
  title: string;
  description: string | null;
  status: ActivityStatus;
  due_date: string | null;
  created_at: string;
}
interface UserActivity {
  id: string;
  title: string;
  description: string;
  date: string;
  status: ActivityStatus;
  createdAt: string;
}

const requiredRole = document.body.dataset.requiredRole as Role | undefined;
const activityList = document.querySelector<HTMLElement>("#activity-list");
const activityEmpty = document.querySelector<HTMLElement>("#activity-empty");
const activityMessage = document.querySelector<HTMLElement>("#activity-message");
const activityModal = document.querySelector<HTMLElement>("#activity-modal");
const activityForm = document.querySelector<HTMLFormElement>("#activity-form");
const activityTitle = document.querySelector<HTMLInputElement>("#activity-title");
const activityDescription = document.querySelector<HTMLTextAreaElement>("#activity-description");
const activityDate = document.querySelector<HTMLInputElement>("#activity-date");
const activityStatus = document.querySelector<HTMLSelectElement>("#activity-status");
const activityFormMessage = document.querySelector<HTMLElement>("#activity-form-message");

const statusLabels: Record<ActivityStatus, string> = {
  completed: "Selesai",
  "in-progress": "Berjalan",
  scheduled: "Terjadwal"
};
const statusClasses: Record<ActivityStatus, string> = {
  completed: "success",
  "in-progress": "warning",
  scheduled: "info"
};

let currentUserId = "";
let activities: UserActivity[] = [];
let showAllActivities = false;
let editingActivityId: string | null = null;
let isSaving = false;

function showActivityMessage(message: string, error = false): void {
  if (!activityMessage) return;
  activityMessage.textContent = message;
  activityMessage.className = error ? "form-message error" : "form-message success";
}
function showFormMessage(message: string, error = true): void {
  if (!activityFormMessage) return;
  activityFormMessage.textContent = message;
  activityFormMessage.className = error ? "form-message error" : "form-message success";
}
function formatActivityDate(value: string): string {
  if (!value) return "Tanpa tanggal";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric", month: "short", year: "numeric"
  }).format(date);
}
function mapDbActivity(row: DbActivity): UserActivity {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    date: row.due_date ?? "",
    status: row.status,
    createdAt: row.created_at
  };
}

/**
 * Impor data localStorage lama satu kali, hanya jika akun belum memiliki
 * aktivitas di Supabase. Data lokal tidak dihapus sehingga tetap menjadi cadangan.
 */
async function migrateLegacyActivities(email: string): Promise<void> {
  if (!email) return;
  const raw = localStorage.getItem(`flowspace_activities_${email.toLowerCase()}`);
  if (!raw) return;

  let legacy: unknown;
  try {
    legacy = JSON.parse(raw);
  } catch {
    console.warn("Data aktivitas lokal tidak valid; migrasi dilewati.");
    return;
  }
  if (!Array.isArray(legacy) || legacy.length === 0) return;

  const { count, error: countError } = await supabase
    .from("activities")
    .select("id", { count: "exact", head: true })
    .eq("user_id", currentUserId);
  if (countError) throw countError;
  if ((count ?? 0) > 0) return;

  const rows = legacy.flatMap((item: any) => {
    if (!item || typeof item.title !== "string" || !item.title.trim() ||
        !["completed", "in-progress", "scheduled"].includes(item.status)) return [];
    return [{
      user_id: currentUserId,
      title: item.title.trim(),
      description: typeof item.description === "string" ? item.description : "",
      status: item.status as ActivityStatus,
      due_date: typeof item.date === "string" && item.date ? item.date : null,
      completed_at: item.status === "completed" ? new Date().toISOString() : null
    }];
  });
  if (!rows.length) return;

  const { error } = await supabase.from("activities").insert(rows);
  if (error) throw error;
  console.info(`Migrasi ${rows.length} aktivitas lama selesai.`);
}

async function loadActivities(): Promise<void> {
  const { data, error } = await supabase
    .from("activities")
    .select("id, title, description, status, due_date, created_at")
    .eq("user_id", currentUserId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  activities = (data ?? []).map(row => mapDbActivity(row as DbActivity));
  renderActivities();
}

function updateActivityStats(): void {
  const total = activities.length;
  const completed = activities.filter(x => x.status === "completed").length;
  const inProgress = activities.filter(x => x.status === "in-progress").length;
  const scheduled = activities.filter(x => x.status === "scheduled").length;
  const values = [total, completed, inProgress, scheduled];
  document.querySelectorAll<HTMLElement>(".stat-card strong").forEach((el, i) => {
    if (i < values.length) el.textContent = String(values[i]);
  });
  document.querySelectorAll<HTMLElement>(".stat-card small").forEach((el, i) => {
    if (i === 0) el.textContent = "Aktivitas tersimpan";
    if (i === 1) el.textContent = total ? `${Math.round(completed / total * 100)}% selesai` : "Belum ada aktivitas";
    if (i === 2) el.textContent = "Perlu perhatian";
    if (i === 3) el.textContent = "Menunggu dikerjakan";
  });
}

function renderActivities(): void {
  if (!activityList || !activityEmpty) return;
  activityList.replaceChildren();
  const sorted = [...activities].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const visible = showAllActivities ? sorted : sorted.slice(0, 4);

  visible.forEach(activity => {
    const row = document.createElement("div");
    row.className = "activity-row";
    const dot = document.createElement("span");
    dot.className = `status-dot ${statusClasses[activity.status]}`;
    const main = document.createElement("div");
    main.className = "activity-main";
    const title = document.createElement("strong");
    title.textContent = activity.title;
    const detail = document.createElement("small");
    detail.textContent = `${formatActivityDate(activity.date)} • ${statusLabels[activity.status]}`;
    main.append(title, detail);
    if (activity.description) {
      const description = document.createElement("small");
      description.className = "activity-description muted";
      description.textContent = activity.description;
      main.append(description);
    }
    const badge = document.createElement("span");
    badge.className = `badge ${statusClasses[activity.status]}`;
    badge.textContent = statusLabels[activity.status];

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "activity-delete";
    editButton.textContent = "Edit";
    editButton.style.color = "var(--primary, #635bff)";
    editButton.setAttribute("aria-label", `Edit aktivitas ${activity.title}`);
    editButton.addEventListener("click", () => openActivityModal(activity));

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "activity-delete";
    deleteButton.textContent = "Hapus";
    deleteButton.setAttribute("aria-label", `Hapus aktivitas ${activity.title}`);
    deleteButton.addEventListener("click", () => void deleteActivity(activity));

    row.append(dot, main, badge, editButton, deleteButton);
    activityList.append(row);
  });

  activityEmpty.hidden = activities.length > 0;
  const viewAllButton = document.querySelector<HTMLButtonElement>("#view-all-activities");
  if (viewAllButton) {
    viewAllButton.textContent = showAllActivities ? "Tampilkan terbaru ↑" : "Lihat semua →";
    viewAllButton.disabled = activities.length <= 4 && !showAllActivities;
  }
  updateActivityStats();
}

function openActivityModal(activity?: UserActivity): void {
  if (!activityModal || !activityForm) return;
  activityForm.reset();
  editingActivityId = activity?.id ?? null;
  if (activityTitle) activityTitle.value = activity?.title ?? "";
  if (activityDescription) activityDescription.value = activity?.description ?? "";
  if (activityDate) activityDate.value = activity?.date || new Date().toISOString().slice(0, 10);
  if (activityStatus) activityStatus.value = activity?.status ?? "scheduled";
  const formTitle = document.querySelector<HTMLElement>("#activity-form-title");
  const submit = activityForm.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (formTitle) formTitle.textContent = editingActivityId ? "Edit Aktivitas" : "Tambah Aktivitas";
  if (submit) submit.textContent = editingActivityId ? "Simpan Perubahan" : "Simpan Aktivitas";
  showFormMessage("");
  activityModal.hidden = false;
  activityTitle?.focus();
}
function closeActivityModal(): void {
  if (activityModal) activityModal.hidden = true;
  editingActivityId = null;
}

async function deleteActivity(activity: UserActivity): Promise<void> {
  if (!window.confirm(`Hapus aktivitas "${activity.title}"?`)) return;
  const { error } = await supabase.from("activities")
    .delete().eq("id", activity.id).eq("user_id", currentUserId);
  if (error) {
    console.error("Delete activity error:", error);
    showActivityMessage("Aktivitas gagal dihapus. Periksa koneksi atau izin database.", true);
    return;
  }
  activities = activities.filter(item => item.id !== activity.id);
  renderActivities();
  showActivityMessage("Aktivitas berhasil dihapus.");
}

document.querySelector<HTMLButtonElement>("#add-activity-btn")
  ?.addEventListener("click", () => openActivityModal());
document.querySelector<HTMLButtonElement>("#close-activity-modal")
  ?.addEventListener("click", closeActivityModal);
document.querySelector<HTMLButtonElement>("#cancel-activity")
  ?.addEventListener("click", closeActivityModal);
activityModal?.addEventListener("click", event => {
  if (event.target === activityModal) closeActivityModal();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeActivityModal();
});
document.querySelector<HTMLButtonElement>("#view-all-activities")
  ?.addEventListener("click", () => {
    showAllActivities = !showAllActivities;
    renderActivities();
  });

activityForm?.addEventListener("submit", async event => {
  event.preventDefault();
  if (isSaving) return;
  const title = activityTitle?.value.trim() ?? "";
  const description = activityDescription?.value.trim() ?? "";
  const date = activityDate?.value ?? "";
  const rawStatus = activityStatus?.value ?? "";

  if (!title || !date || !["completed", "in-progress", "scheduled"].includes(rawStatus)) {
    showFormMessage("Lengkapi nama, tanggal, dan status aktivitas.");
    return;
  }

  const status = rawStatus as ActivityStatus;
  const payload = {
    title,
    description,
    due_date: date,
    status,
    completed_at: status === "completed" ? new Date().toISOString() : null
  };

  isSaving = true;
  const submit = activityForm.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (submit) submit.disabled = true;
  const wasEditing = Boolean(editingActivityId);
  try {
    if (editingActivityId) {
      const { error } = await supabase.from("activities")
        .update(payload).eq("id", editingActivityId).eq("user_id", currentUserId);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("activities")
        .insert({ ...payload, user_id: currentUserId });
      if (error) throw error;
    }
    await loadActivities();
    closeActivityModal();
    showActivityMessage(wasEditing ? "Aktivitas berhasil diperbarui." : "Aktivitas berhasil ditambahkan.");
  } catch (error) {
    console.error("Save activity error:", error);
    showFormMessage("Aktivitas gagal disimpan. Periksa koneksi atau izin database.");
  } finally {
    isSaving = false;
    if (submit) submit.disabled = false;
  }
});

async function initializeDashboard(): Promise<void> {
  try {
    const { data: authData, error: authError } = await supabase.auth.getSession();
    const user = authData.session?.user;
    if (authError || !user) {
      window.location.replace("/login.html");
      return;
    }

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

    if (requiredRole && profile.role !== requiredRole) {
      window.location.replace(profile.role === "admin" ? "/admin-dashboard.html" : "/user-dashboard.html");
      return;
    }

    currentUserId = user.id;
    const name = profile.full_name || user.email?.split("@")[0] || "Pengguna";
    document.querySelectorAll<HTMLElement>("[data-user-name]").forEach(el => el.textContent = name);
    document.querySelectorAll<HTMLElement>("[data-user-email]").forEach(el => el.textContent = user.email ?? "");
    document.querySelectorAll<HTMLElement>("[data-user-avatar]").forEach(el => el.textContent = name.charAt(0).toUpperCase());
    document.querySelectorAll<HTMLElement>("[data-user-firstname]").forEach(el => el.textContent = name.split(" ")[0]);

    await migrateLegacyActivities(user.email ?? "");
    await loadActivities();
  } catch (error) {
    console.error("Dashboard initialization error:", error);
    showActivityMessage("Dashboard gagal memuat data. Periksa koneksi dan konfigurasi Supabase.", true);
  }
}
void initializeDashboard();
