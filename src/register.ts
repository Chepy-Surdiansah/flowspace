import "./main.ts";
import { supabase } from "./supabase";

type AccountType = "user" | "admin";

let accountType: AccountType = "user";
let isSubmitting = false;

const tabs = document.querySelectorAll<HTMLButtonElement>("[data-role]");
const form = document.querySelector<HTMLFormElement>("#register-form");
const nameInput = document.querySelector<HTMLInputElement>("#reg-name");
const emailInput = document.querySelector<HTMLInputElement>("#reg-email");
const passwordInput = document.querySelector<HTMLInputElement>("#reg-password");
const confirmInput = document.querySelector<HTMLInputElement>("#reg-confirm");
const codeInput = document.querySelector<HTMLInputElement>("#reg-code");
const codeField = document.querySelector<HTMLElement>("#admin-code-field");
const message = document.querySelector<HTMLElement>("#register-message");
const submitButton = document.querySelector<HTMLButtonElement>("#register-submit");

function setError(field: string, text: string): void {
  const el = document.querySelector<HTMLElement>(`[data-error-for="${field}"]`);
  if (el) el.textContent = text;
}

function clearErrors(): void {
  ["name", "email", "password", "confirm", "code"].forEach(field => setError(field, ""));
  if (message) message.textContent = "";
}

function showMessage(text: string, type: "success" | "error"): void {
  if (!message) return;
  message.textContent = text;
  message.style.color = type === "success" ? "#31a86e" : "#d34848";
}

function setLoading(loading: boolean): void {
  isSubmitting = loading;
  if (!submitButton) return;
  submitButton.disabled = loading;
  submitButton.textContent = loading
    ? "Memproses..."
    : accountType === "admin" ? "Daftar sebagai Admin" : "Daftar";
}

tabs.forEach(tab => {
  tab.addEventListener("click", () => {
    const type = tab.dataset.role;
    if (type !== "user" && type !== "admin") return;
    accountType = type;
    tabs.forEach(item => {
      item.classList.toggle("active", item === tab);
      item.setAttribute("aria-pressed", String(item === tab));
    });
    if (codeField) codeField.hidden = type !== "admin";
    if (submitButton) submitButton.textContent = type === "admin" ? "Daftar sebagai Admin" : "Daftar";
    clearErrors();
  });
});

document.querySelector<HTMLButtonElement>("[data-password-toggle]")
  ?.addEventListener("click", () => {
    if (!passwordInput) return;
    const show = passwordInput.type === "password";
    passwordInput.type = show ? "text" : "password";
    if (confirmInput) confirmInput.type = show ? "text" : "password";
  });

function friendlyError(error: { message?: string }, isAdmin: boolean): string {
  const text = (error.message ?? "").toLowerCase();
  if (text.includes("already registered") || text.includes("already been registered")) {
    return "Email ini sudah terdaftar. Silakan login.";
  }
  if (text.includes("password")) return "Password tidak memenuhi syarat. Gunakan minimal 6 karakter.";
  if (text.includes("rate limit") || text.includes("too many")) {
    return "Terlalu banyak percobaan. Tunggu beberapa saat lalu coba lagi.";
  }
  if (isAdmin && (text.includes("database error") || text.includes("kode undangan"))) {
    return "Kode undangan admin tidak valid, sudah dipakai, atau kedaluwarsa.";
  }
  return "Pendaftaran gagal. Periksa data Anda lalu coba lagi.";
}

form?.addEventListener("submit", async event => {
  event.preventDefault();
  if (isSubmitting) return;
  clearErrors();

  const fullName = nameInput?.value.trim() ?? "";
  const email = emailInput?.value.trim().toLowerCase() ?? "";
  const password = passwordInput?.value ?? "";
  const confirm = confirmInput?.value ?? "";
  const code = (codeInput?.value ?? "").trim().toUpperCase();
  const isAdmin = accountType === "admin";
  let valid = true;

  if (fullName.length < 2) { setError("name", "Nama minimal 2 karakter."); valid = false; }
  if (!email) { setError("email", "Email wajib diisi."); valid = false; }
  else if (!emailInput?.checkValidity() || !email.endsWith("@gmail.com")) { setError("email", "Gunakan alamat Gmail (@gmail.com)."); valid = false; }
  if (password.length < 6) { setError("password", "Password minimal 6 karakter."); valid = false; }
  if (confirm !== password) { setError("confirm", "Konfirmasi password tidak sama."); valid = false; }
  if (isAdmin && !code) { setError("code", "Kode undangan admin wajib diisi."); valid = false; }
  if (!valid) return;

  setLoading(true);
  showMessage("Membuat akun...", "success");

  try {
    const metadata: Record<string, string> = { full_name: fullName };
    if (isAdmin) metadata.admin_invite_code = code;

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: metadata, emailRedirectTo: `${window.location.origin}/login.html` }
    });

    if (error) {
      showMessage(friendlyError(error, isAdmin), "error");
      return;
    }

    // Email sudah terdaftar (konfirmasi email aktif): Supabase mengembalikan user tanpa identitas.
    if (data.user && data.user.identities?.length === 0) {
      showMessage("Email ini sudah terdaftar. Silakan login.", "error");
      return;
    }

    if (data.session && data.user) {
      const { data: profile } = await supabase
        .from("profiles").select("role").eq("id", data.user.id).single<{ role: string }>();
      showMessage("Akun berhasil dibuat. Mengalihkan...", "success");
      window.location.replace(profile?.role === "admin" ? "/admin-dashboard.html" : "/user-dashboard.html");
      return;
    }

    showOtp(email);
  } catch (error) {
    console.error("FlowSpace register error:", error);
    showMessage("Terjadi kesalahan saat menghubungkan ke server. Coba lagi.", "error");
  } finally {
    setLoading(false);
  }
});

// ---------- Verifikasi OTP ----------
const otpForm = document.querySelector<HTMLFormElement>("#otp-form")!;
const otpInput = document.querySelector<HTMLInputElement>("#otp-code")!;
const otpMessage = document.querySelector<HTMLElement>("#otp-message")!;
let pendingEmail = "";

function otpStatus(text: string, ok = false): void {
  otpMessage.textContent = text;
  otpMessage.style.color = ok ? "#31a86e" : "#d34848";
}

function showOtp(email: string): void {
  pendingEmail = email;
  document.querySelector("#otp-email")!.textContent = email;
  form!.hidden = true;
  document.querySelector<HTMLElement>("[data-role-tabs]")!.hidden = true;
  otpForm.hidden = false;
  otpInput.focus();
}

otpForm.addEventListener("submit", async event => {
  event.preventDefault();
  const token = otpInput.value.trim();
  if (!/^\d{6,10}$/.test(token)) return otpStatus("Masukkan kode angka dari email.");
  const { data, error } = await supabase.auth.verifyOtp({ email: pendingEmail, token, type: "signup" });
  if (error || !data.user) return otpStatus("Kode salah atau kedaluwarsa.");
  const { data: profile } = await supabase
    .from("profiles").select("role").eq("id", data.user.id).single<{ role: string }>();
  window.location.replace(profile?.role === "admin" ? "/admin-dashboard.html" : "/user-dashboard.html");
});

document.querySelector("#otp-resend")!.addEventListener("click", async () => {
  const { error } = await supabase.auth.resend({ type: "signup", email: pendingEmail });
  otpStatus(error ? "Belum bisa mengirim ulang. Tunggu sekitar 1 menit." : "Kode baru dikirim.", !error);
});

// Dari tautan undangan (#email=..&code=..) atau dari halaman login (#verify=..)
const link = new URLSearchParams(window.location.hash.slice(1));
const verifyEmail = link.get("verify");
if (verifyEmail) showOtp(verifyEmail);
else if (link.get("code")) {
  document.querySelector<HTMLButtonElement>('[data-role="admin"]')!.click();
  codeInput!.value = link.get("code")!;
  emailInput!.value = link.get("email") ?? "";
}
