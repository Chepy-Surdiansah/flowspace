import { createClient } from "@supabase/supabase-js";
import nodemailer from "nodemailer";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  const token = (req.headers.authorization || "").replace("Bearer ", "");
  const email = String(req.body?.email || "").trim().toLowerCase();
  if (!token || !/^[a-z0-9._+-]+@gmail\.com$/.test(email)) return res.status(400).end();

  const { VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, GMAIL_USER, GMAIL_APP_PASSWORD, APP_URL } = process.env;
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD || !APP_URL) return res.status(500).end();

  // Dijalankan sebagai pemanggil: database menolak jika bukan admin aktif.
  const supabase = createClient(VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false }
  });
  const { data: code, error } = await supabase.rpc("create_admin_invite", { p_email: email });
  if (error) return res.status(403).end();

  const url = `${APP_URL.replace(/\/$/, "")}/register.html#email=${encodeURIComponent(email)}&code=${code}`;
  try {
    await nodemailer
      .createTransport({ service: "gmail", auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD } })
      .sendMail({
        from: `FlowSpace <${GMAIL_USER}>`,
        to: email,
        subject: "Undangan admin FlowSpace",
        text: `Anda diundang menjadi admin FlowSpace.\n\nDaftar di: ${url}\nKode undangan: ${code}\n\nBerlaku 7 hari, sekali pakai. Setelah mendaftar, masukkan kode OTP yang dikirim ke email ini.`
      });
  } catch (err) {
    console.error(err);
    return res.status(502).end();
  }
  return res.status(200).json({ ok: true });
}
