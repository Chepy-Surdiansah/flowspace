import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const page = (file: string) => fileURLToPath(new URL(`./${file}`, import.meta.url));

// Aplikasi multi-halaman: setiap file HTML di root menjadi entry build.
export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        index: page("index.html"),
        login: page("login.html"),
        register: page("register.html"),
        userDashboard: page("user-dashboard.html"),
        adminDashboard: page("admin-dashboard.html"),
        settings: page("settings.html")
      }
    }
  }
});