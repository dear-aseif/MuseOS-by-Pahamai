-- MuseOS Seed Data v1: 4 Agent Muse
-- Idempotent: aman dijalankan berulang kali.

insert into public.agents (slug, name, division, description, brand_color, is_orchestrator, is_active)
values
  (
    'elsa',
    'Elsa',
    'Business Development & Internal',
    'Mengelola pengembangan bisnis, koordinasi internal agency, dan disiapkan sebagai orchestrator lintas divisi.',
    '#7C3AED',
    true,
    true
  ),
  (
    'sam',
    'Sam',
    'Product Development (App & Web)',
    'Membangun dan mengembangkan produk aplikasi serta web agency dari arsitektur hingga rilis.',
    '#2563EB',
    false,
    true
  ),
  (
    'deva',
    'Deva',
    'Marketing & Social Media / Meta Apps',
    'Menangani strategi pemasaran digital, kampanye media sosial, dan operasional Meta Apps.',
    '#E11D48',
    false,
    true
  ),
  (
    'lulu',
    'Lulu',
    'Cybersecurity, Maintenance & Debugging',
    'Menjaga keamanan siber, pemeliharaan infrastruktur, audit akses, serta debugging sistem.',
    '#059669',
    false,
    true
  )
on conflict (slug) do update set
  name = excluded.name,
  division = excluded.division,
  description = excluded.description,
  brand_color = excluded.brand_color,
  is_orchestrator = excluded.is_orchestrator,
  is_active = excluded.is_active,
  updated_at = now();
