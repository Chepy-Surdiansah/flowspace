import { supabase } from "./supabase";

const THEME_KEY = "flowspace_theme";

function applyTheme(theme?: string): void {
  const saved = theme ?? localStorage.getItem(THEME_KEY) ?? "light";
  document.documentElement.classList.toggle("dark", saved === "dark");
  document.querySelectorAll<HTMLElement>("[data-theme-toggle]").forEach((button) => {
    button.textContent = saved === "dark" ? "☀" : "☾";
  });
  updateDashboardPreview(saved);
}

function initTheme(): void {
  applyTheme();
  document.querySelectorAll<HTMLElement>("[data-theme-toggle]").forEach((button) => {
    button.addEventListener("click", () => {
      const next = document.documentElement.classList.contains("dark") ? "light" : "dark";
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  });
  document.querySelectorAll<HTMLElement>("[data-set-theme]").forEach((button) => {
    button.addEventListener("click", () => {
      const theme = button.dataset.setTheme === "dark" ? "dark" : "light";
      localStorage.setItem(THEME_KEY, theme);
      applyTheme(theme);
    });
  });
}

function initMobileMenu(): void {
  const menuButton = document.querySelector<HTMLElement>("[data-mobile-menu]");
  const nav = document.querySelector<HTMLElement>("[data-nav-links]");
  menuButton?.addEventListener("click", () => nav?.classList.toggle("open"));
}

function initSidebar(): void {
  const button = document.querySelector<HTMLElement>("[data-sidebar-toggle]");
  const sidebar = document.querySelector<HTMLElement>(".sidebar");
  button?.addEventListener("click", () => sidebar?.classList.toggle("open"));
}

async function logout(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error("FlowSpace logout error:", error);
    return;
  }
  window.location.replace("/index.html");
}

document.querySelectorAll<HTMLElement>("[data-logout]").forEach((button) => {
  button.addEventListener("click", () => void logout());
});

async function initAuthNavigation(): Promise<void> {
  const authButton = document.querySelector<HTMLAnchorElement>("#auth-nav-button");
  if (!authButton) return;

  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session?.user) {
    authButton.textContent = "Login";
    authButton.href = "/login.html";
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles").select("role, status").eq("id", session.user.id).maybeSingle();

  if (profileError || !profile || profile.status !== "active") {
    authButton.textContent = "Login";
    authButton.href = "/login.html";
    return;
  }

  authButton.textContent = "Dashboard";
  authButton.href = profile.role === "admin" ? "/admin-dashboard.html" : "/user-dashboard.html";
}

async function initAuthUserDisplay(): Promise<void> {
  const sections = document.querySelectorAll<HTMLElement>("[data-auth-user]");
  if (!sections.length) return;

  const { data: { session }, error } = await supabase.auth.getSession();
  if (error || !session?.user) {
    sections.forEach((element) => { element.style.display = "none"; });
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles").select("full_name, status").eq("id", session.user.id).maybeSingle();

  if (profileError || !profile || profile.status !== "active") {
    sections.forEach((element) => { element.style.display = "none"; });
    return;
  }

  const name = profile.full_name?.trim() || session.user.email?.split("@")[0] || "Pengguna";
  sections.forEach((element) => { element.style.display = ""; });
  document.querySelectorAll<HTMLElement>("[data-user-firstname]").forEach((el) => {
    el.textContent = name.split(" ")[0];
  });
  document.querySelectorAll<HTMLElement>("[data-user-avatar]").forEach((el) => {
    el.textContent = name.charAt(0).toUpperCase();
  });
}

function updateDashboardPreview(theme?: string): void {
  const preview = document.querySelector<HTMLImageElement>("#dashboard-preview");
  if (!preview) return;
  const currentTheme = theme ??
    (document.documentElement.classList.contains("dark") ? "dark" : "light");
  const isDark = currentTheme === "dark";
  preview.src = isDark
    ? "/assets/images/flowspace-dark-dashboard.png"
    : "/assets/images/flowspace-light-dashboard.png";
  preview.alt = isDark
    ? "Preview dashboard FlowSpace tema gelap"
    : "Preview dashboard FlowSpace tema terang";
}

function initReveal(): void {
  const items = document.querySelectorAll<HTMLElement>("[data-reveal]");
  if (!items.length) return;

  // Jeda bertahap antar elemen yang bersaudara (kartu dalam satu grid)
  const counters = new Map<Element, number>();
  items.forEach((item) => {
    const parent = item.parentElement;
    if (!parent) return;
    const index = counters.get(parent) ?? 0;
    counters.set(parent, index + 1);
    item.style.setProperty("--reveal-delay", `${Math.min(index, 4) * 80}ms`);
  });

  if (!("IntersectionObserver" in window)) {
    items.forEach((item) => item.classList.add("in"));
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("in");
      observer.unobserve(entry.target);
    });
  }, { threshold: 0.15, rootMargin: "0px 0px -40px 0px" });

  items.forEach((item) => observer.observe(item));
}

initTheme();
initMobileMenu();
initSidebar();
initReveal();
void initAuthNavigation();
void initAuthUserDisplay();
