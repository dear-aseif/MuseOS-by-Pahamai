import { defineCloudflareConfig } from "@opennextjs/cloudflare";

export default defineCloudflareConfig({
  // Gunakan konfigurasi default OpenNext Cloudflare untuk Task 0.
  // Caching R2/KV dapat diaktifkan pada task berikutnya jika diperlukan ISR.
});
