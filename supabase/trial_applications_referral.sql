-- 無料体験申込フォームへ「紹介者のお名前（お友達紹介割）」列を追加（2026-12-14）
-- Supabase の SQL Editor で実行してください。

alter table public.trial_applications
  add column if not exists referrer_name text;
