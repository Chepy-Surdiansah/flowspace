import "./main.ts";
import { supabase } from "./supabase";

type Role = "user" | "admin";

interface Profile {
  full_name: string | null;
  role: Role;
  status: string;
}

let selectedRole: Role = "user";
let isSubmitting = false;

const roleTabs = document.querySelectorAll<HTMLButtonElement>("[data-role]");
const emailInput = document.querySelector<HTMLInputElement>("#email");
const passwordInput = document.querySelector<HTMLInputElement>("#password");
const form = document.querySelector<HTMLFormElement>("#login-form");
const message = document.querySelector<HTMLElement>("#login-message");
const submitButton = form?.querySelector<HTMLButtonElement>('button[type="submit"]');

function setError(field: string, text: string): void {
  const element = document.querySelector<HTMLElement>(`[data-error-for="${field}"]`);
  if (element) element.textContent = text;
}

function showMessage(text: string, type: "success" | "error"): void {
  if (!message) return;
  message.textContent = text;
  message.style.color = type === "success" ? "#31a86e" : "#d34848";
}

function setLoading(loading: boolean): void {
  isSubmitting = loading;
  if (submitButton) {
    submitButton.disabled = loading;
    submitButton.textContent = loading ? "Memproses..." : "Login";
  }
}

roleTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    const role = tab.dataset.role;
    if (role !== "user" && role !== "admin") return;

    selectedRole = role;
    roleTabs.forEach((item) => {
      item.classList.toggle("active", item === tab);
      item.setAttribute("aria-pressed", String(item === tab));
    });

    setError("email", "");
    setError("password", "");
    if (message) message.textContent = "";
  });
});

document.querySelector<HTMLButtonElement>("[data-password-toggle]")
  ?.addEventListener("click", () => {
    if (!passwordInput) return;
    passwordInput.type = passwordInput.type === "password" ? "text" : "password";
  });

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (isSubmitting) return;

  setError("email", "");
  setError("password", "");
  if (message) message.textContent = "";

  const email = emailInput?.value.trim().toLowerCase() ?? "";
  const password = passwordInput?.value ?? "";
  let valid = true;

  if (!email) {
    setError("email", "Email wajib diisi.");
    valid = false;
  } else if (!emailInput?.checkValidity()) {
    setError("email", "Masukkan alamat email yang valid.");
    valid = false;
  }

  if (!password) {
    setError("password", "Password wajib diisi.");
    valid = false;
  }

  if (!valid) return;

  setLoading(true);
  showMessage("Memeriksa akun...", "success");

  try {
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    if (authError?.code === "email_not_confirmed") {
      window.location.assign(`/register.html#verify=${encodeURIComponent(email)}`);
      return;
    }

    if (authError || !authData.user) {
      showMessage("Email atau password tidak sesuai.", "error");
      return;
    }

    const { data: profile, error: profileError } = await supabase
      .from("profiles")
      .select("full_name, role, status")
      .eq("id", authData.user.id)
      .single<Profile>();

    if (profileError || !profile) {
      await supabase.auth.signOut();
      showMessage("Profil akun tidak ditemukan. Hubungi administrator.", "error");
      return;
    }

    if (profile.status !== "active") {
      await supabase.auth.signOut();
      showMessage("Akun Anda tidak aktif. Hubungi administrator.", "error");
      return;
    }

    if (profile.role !== selectedRole) {
      await supabase.auth.signOut();
      showMessage(
        `Role akun di database adalah "${profile.role}", sedangkan tab yang dipilih adalah "${selectedRole}". Pilih tab yang sesuai atau periksa kolom role pada tabel profiles.`,
        "error"
      );
      return;
    }

    showMessage("Login berhasil. Mengalihkan...", "success");
    window.location.replace(
      profile.role === "admin" ? "/admin-dashboard.html" : "/user-dashboard.html"
    );
  } catch (error) {
    console.error("FlowSpace login error:", error);
    showMessage("Terjadi kesalahan saat menghubungkan ke server. Coba lagi.", "error");
  } finally {
    setLoading(false);
  }
});
