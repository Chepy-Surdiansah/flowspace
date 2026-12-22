import "./main.ts";
import { supabase } from "./supabase.ts";

type Role = "user" | "admin";

interface Profile {
  id: string;
  full_name: string | null;
  email: string;
  role: Role;
  status: string;
}

interface NotificationPreferences {
  reminders: boolean;
  completed: boolean;
  summary: boolean;
}

const defaultNotificationPreferences: NotificationPreferences = {
  reminders: true,
  completed: true,
  summary: false
};

let currentProfile: Profile | null = null;

function setMessage(element: HTMLElement | null, message: string, type: "success" | "error"): void {
  if (!element) return;
  element.textContent = message;
  element.className = `form-message ${type}`;
}

function setNotificationStatus(message: string): void {
  const status = document.querySelector<HTMLElement>("#notification-status");
  if (status) status.textContent = message;
}

async function getCurrentProfile(): Promise<Profile | null> {
  const { data: { user }, error: sessionError } = await supabase.auth.getUser();
  if (sessionError || !user) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, email, role, status")
    .eq("id", user.id)
    .single();

  if (error || !data) {
    console.error("Gagal mengambil profil:", error);
    return null;
  }

  return data as Profile;
}

function initDashboardNavigation(profile: Profile): void {
  const nav = document.querySelector<HTMLElement>("#dashboard-nav");
  if (!nav) return;

  const dashboardUrl = profile.role === "admin"
    ? "/admin-dashboard.html"
    : "/user-dashboard.html";

  nav.innerHTML = `
    <a class="sidebar-link" href="${dashboardUrl}">▦ Dashboard</a>
  `;
}

function fillProfile(profile: Profile): void {
  const nameInput = document.querySelector<HTMLInputElement>("#profile-name");
  const emailInput = document.querySelector<HTMLInputElement>("#profile-email");
  const userText = document.querySelector<HTMLElement>("[data-settings-user]");
  const name = profile.full_name?.trim() || profile.email.split("@")[0];

  if (nameInput) nameInput.value = name;
  if (emailInput) {
    emailInput.value = profile.email;
    emailInput.readOnly = true;
    emailInput.title = "Email dikelola melalui akun Supabase Auth.";
  }
  if (userText) userText.textContent = `${name} • ${profile.email} • ${profile.role}`;
}

async function initProfileForm(profile: Profile): Promise<void> {
  const form = document.querySelector<HTMLFormElement>("#profile-form");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const nameInput = document.querySelector<HTMLInputElement>("#profile-name");
    const message = document.querySelector<HTMLElement>("#profile-message");
    const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    const newName = nameInput?.value.trim() ?? "";

    if (!newName) {
      setMessage(message, "Nama wajib diisi.", "error");
      return;
    }

    if (submitButton) submitButton.disabled = true;
    try {
      const { error } = await supabase
        .from("profiles")
        .update({ full_name: newName })
        .eq("id", profile.id);

      if (error) throw error;

      const { error: metadataError } = await supabase.auth.updateUser({
        data: { full_name: newName }
      });
      if (metadataError) console.warn("Nama profil tersimpan, tetapi metadata Auth gagal diperbarui:", metadataError);

      profile.full_name = newName;
      fillProfile(profile);
      document.querySelectorAll<HTMLElement>("[data-user-name]").forEach((el) => el.textContent = newName);
      document.querySelectorAll<HTMLElement>("[data-user-firstname]").forEach((el) => el.textContent = newName.split(/\s+/)[0]);
      setMessage(message, "Profil berhasil diperbarui.", "success");
    } catch (error) {
      console.error("Gagal memperbarui profil:", error);
      setMessage(message, "Profil gagal diperbarui. Periksa koneksi atau izin database.", "error");
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

async function initPasswordForm(): Promise<void> {
  const form = document.querySelector<HTMLFormElement>("#password-form");
  if (!form) return;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const currentPassword = document.querySelector<HTMLInputElement>("#current-password");
    const newPassword = document.querySelector<HTMLInputElement>("#new-password");
    const confirmPassword = document.querySelector<HTMLInputElement>("#confirm-password");
    const message = document.querySelector<HTMLElement>("#password-message");

    if (!currentPassword || !newPassword || !confirmPassword) return;
    if (newPassword.value.length < 6) {
      setMessage(message, "Password baru minimal 6 karakter.", "error");
      return;
    }
    if (newPassword.value !== confirmPassword.value) {
      setMessage(message, "Konfirmasi password tidak cocok.", "error");
      return;
    }
    if (currentPassword.value === newPassword.value) {
      setMessage(message, "Password baru harus berbeda dari password lama.", "error");
      return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.email) {
      setMessage(message, "Sesi login tidak ditemukan. Silakan login kembali.", "error");
      return;
    }

    const submitButton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    const otpGroup = document.querySelector<HTMLElement>("#password-otp-group")!;
    const otpInput = document.querySelector<HTMLInputElement>("#password-otp")!;

    try {
      // Langkah 2: password hanya diganti setelah OTP terverifikasi.
      if (!otpGroup.hidden) {
        const { error: otpError } = await supabase.auth.verifyOtp({
          email: user.email, token: otpInput.value.trim(), type: "email"
        });
        if (otpError) {
          setMessage(message, "Kode OTP salah atau kedaluwarsa. Muat ulang halaman untuk meminta kode baru.", "error");
          return;
        }
        const { error } = await supabase.auth.updateUser({ password: newPassword.value });
        if (error) throw error;
        form.reset();
        otpGroup.hidden = true;
        setMessage(message, "Password berhasil diubah.", "success");
        return;
      }

      // Langkah 1: cek password lama, lalu kirim OTP.
      // Verifikasi password lama dengan autentikasi ulang sebelum mengganti password.
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword.value
      });
      if (verifyError) {
        setMessage(message, "Password saat ini salah.", "error");
        return;
      }

      const { error } = await supabase.auth.signInWithOtp({
        email: user.email, options: { shouldCreateUser: false }
      });
      if (error) throw error;
      otpGroup.hidden = false;
      otpInput.focus();
      setMessage(message, "Kode OTP dikirim ke email Anda. Masukkan kode, lalu klik Ubah Password lagi.", "success");
    } catch (error) {
      console.error("Gagal mengubah password:", error);
      setMessage(message, "Password gagal diubah. Silakan coba kembali.", "error");
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

async function saveUserSettings(
  profile: Profile,
  values: { compact_mode?: boolean; notifications?: NotificationPreferences }
): Promise<void> {
  const { error } = await supabase
    .from("user_settings")
    .upsert({
      user_id: profile.id,
      ...values,
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });

  if (error) throw error;
}

async function initCompactMode(profile: Profile): Promise<void> {
  const toggle = document.querySelector<HTMLInputElement>("#compact-mode");
  if (!toggle) return;

  const { data, error } = await supabase
    .from("user_settings")
    .select("compact_mode")
    .eq("user_id", profile.id)
    .maybeSingle();

  if (error) console.error("Gagal memuat mode ringkas:", error);
  const enabled = data?.compact_mode === true;
  toggle.checked = enabled;
  document.body.classList.toggle("compact", enabled);

  toggle.addEventListener("change", async () => {
    document.body.classList.toggle("compact", toggle.checked);
    toggle.disabled = true;
    try {
      await saveUserSettings(profile, { compact_mode: toggle.checked });
    } catch (error) {
      console.error("Gagal menyimpan mode ringkas:", error);
      toggle.checked = !toggle.checked;
      document.body.classList.toggle("compact", toggle.checked);
    } finally {
      toggle.disabled = false;
    }
  });
}

async function initNotificationSettings(profile: Profile): Promise<void> {
  const reminders = document.querySelector<HTMLInputElement>("#notify-reminders");
  const completed = document.querySelector<HTMLInputElement>("#notify-completed");
  const summary = document.querySelector<HTMLInputElement>("#notify-summary");
  const resetButton = document.querySelector<HTMLButtonElement>("#reset-notifications");
  if (!reminders || !completed || !summary || !resetButton) return;

  const inputs = [reminders, completed, summary];

  const renderPreferences = async (): Promise<void> => {
    const { data, error } = await supabase
      .from("user_settings")
      .select("notifications")
      .eq("user_id", profile.id)
      .maybeSingle();

    if (error) throw error;
    const saved = (data?.notifications ?? {}) as Partial<NotificationPreferences>;
    reminders.checked = typeof saved.reminders === "boolean" ? saved.reminders : defaultNotificationPreferences.reminders;
    completed.checked = typeof saved.completed === "boolean" ? saved.completed : defaultNotificationPreferences.completed;
    summary.checked = typeof saved.summary === "boolean" ? saved.summary : defaultNotificationPreferences.summary;
  }

  const savePreferences = async (): Promise<void> => {
    const preferences: NotificationPreferences = {
      reminders: reminders.checked,
      completed: completed.checked,
      summary: summary.checked
    };
    inputs.forEach((input) => input.disabled = true);
    try {
      await saveUserSettings(profile, { notifications: preferences });
      setNotificationStatus("Pengaturan berhasil disimpan.");
    } catch (error) {
      console.error("Gagal menyimpan notifikasi:", error);
      setNotificationStatus("Gagal menyimpan pengaturan. Coba lagi.");
      await renderPreferences();
    } finally {
      inputs.forEach((input) => input.disabled = false);
    }
  }

  try {
    await renderPreferences();
  } catch (error) {
    console.error("Gagal memuat notifikasi:", error);
    setNotificationStatus("Pengaturan gagal dimuat.");
  }

  inputs.forEach((input) => input.addEventListener("change", () => { void savePreferences(); }));

  resetButton.addEventListener("click", async () => {
    if (!window.confirm("Kembalikan pengaturan notifikasi ke nilai awal?")) return;
    resetButton.disabled = true;
    try {
      await saveUserSettings(profile, { notifications: defaultNotificationPreferences });
      await renderPreferences();
      setNotificationStatus("Pengaturan notifikasi berhasil direset.");
    } catch (error) {
      console.error("Gagal mereset notifikasi:", error);
      setNotificationStatus("Pengaturan gagal direset. Coba lagi.");
    } finally {
      resetButton.disabled = false;
    }
  });
}

async function initSettings(): Promise<void> {
  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session) {
    window.location.replace("/login.html");
    return;
  }

  const profile = await getCurrentProfile();
  if (!profile || profile.status !== "active" || (profile.role !== "user" && profile.role !== "admin")) {
    await supabase.auth.signOut();
    window.location.replace("/login.html");
    return;
  }

  currentProfile = profile;
  initDashboardNavigation(profile);
  fillProfile(profile);

  // Tombol logout menggunakan sesi Supabase, bukan localStorage lama.
  document.querySelector<HTMLElement>("[data-logout]")?.addEventListener("click", async () => {
    const button = document.querySelector<HTMLButtonElement>("[data-logout]");
    if (button) button.disabled = true;
    await supabase.auth.signOut();
    window.location.replace("/login.html");
  });

  await initProfileForm(profile);
  await initPasswordForm();
  await initCompactMode(profile);
  await initNotificationSettings(profile);
}

void initSettings();
