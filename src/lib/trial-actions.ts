"use server";

import { getSupabaseClient } from "@/lib/supabase";
import { sendTrialMails } from "@/lib/emails";
import { isValidTargetGrade, trialForm } from "@/lib/content";
import { isBookable, slotsOverlap, type TrialSchedule } from "@/lib/trial-schedule";
import { loadTrialSchedule } from "@/lib/trial-schedule-data";
import { sanitizeVisitSource, type VisitSource } from "@/lib/visit-source";
import { isValidTel, normalizeTel } from "@/lib/tel";

export type TrialApplicationInput = {
  subject: string;
  targetGrade: string;
  name: string;
  kana: string;
  gradeYear: string;
  /** 学校名（2026-11-23 にフォームから削除。互換用に任意項目として残す） */
  school?: string;
  email: string;
  /** 電話番号（必須） */
  tel: string;
  preferredDate: string;
  preferredTime: string;
  message: string;
  consent: boolean;
  /** ボット対策の隠し項目。人間が入力することはない */
  website: string;
  /** 知ったきっかけ（任意） */
  heardFrom?: string;
  /** お友達紹介の紹介者氏名（任意） */
  referrerName?: string;
  /** ブラウザが覚えていた流入元（初めて来たとき・申し込み前に外から来たとき）。visit-source.ts */
  firstTouch?: VisitSource | null;
  lastTouch?: VisitSource | null;
};

export type SubmitResult = { ok: true } | { ok: false; message: string };

/** 日付（YYYY-MM-DD）ごとの、すでに埋まっている時間の一覧 */
export type TakenSlots = Record<string, string[]>;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Postgres の一意制約違反エラーコード */
const UNIQUE_VIOLATION = "23505";

/**
 * 存在しない列に書こうとしたときのエラーコード（Supabase の API が返すものと、Postgres のもの）。
 * trial_applications_source.sql の実行前は、きっかけ・流入元の列が無いのでこれになる
 */
const MISSING_COLUMN = ["PGRST204", "42703"];

/**
 * 申し込みフォームのカレンダーに使う受付設定。
 * ページのキャッシュを通さずに毎回取得するので、管理画面での変更がすぐ反映される。
 */
export async function getTrialSchedule(): Promise<TrialSchedule> {
  return loadTrialSchedule();
}

/**
 * 指定期間内で、すでに予約が入っている日時の一覧を取得する。
 * 無料体験と授業は同じ受付枠を共有するため、種別を問わず埋まっている日時を返す。
 * 氏名・連絡先などの個人情報は含まれない（Supabase側の trial_taken_slots 関数がそう作られている）。
 * 取得に失敗した場合は空を返し、カレンダー側は「制約なし」として動作を続ける。
 */
export async function getTakenSlots(fromDate: string, toDate: string): Promise<TakenSlots> {
  const supabase = getSupabaseClient();
  if (!supabase) return {};

  const { data, error } = await supabase.rpc("trial_taken_slots", {
    p_from: fromDate,
    p_to: toDate,
  });

  if (error) {
    console.error("[trial] 予約状況の取得に失敗しました:", error.message);
    return {};
  }

  const taken: TakenSlots = {};
  for (const row of (data ?? []) as { preferred_date: string; preferred_time: string }[]) {
    (taken[row.preferred_date] ??= []).push(row.preferred_time);
  }
  return taken;
}

/**
 * 生徒管理アプリ（LINE。C:\商業検定ラボ\student-manager）の、新しい申し込みを塾長の LINE に知らせる窓口。
 * 申し込みの id だけを送り、アプリは台帳からその行を読み直して、今できた申し込みのときだけ1回知らせる
 * （合言葉は使わない。id 以外は送らないので、ここから個人情報は出ない）
 */
const STUDENT_APP_NOTIFY_URL = "https://shogyo-lab-students.morita-tomonobu15.workers.dev/api/website/trial";

/** アプリに知らせる。失敗しても申し込みは成立しているので、記録だけ残す */
async function notifyStudentApp(id: string) {
  try {
    const res = await fetch(STUDENT_APP_NOTIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!res.ok) console.error("[trial] 生徒管理アプリへの知らせに失敗しました:", res.status);
  } catch (error) {
    console.error("[trial] 生徒管理アプリへの知らせに失敗しました:", error);
  }
}

/**
 * 無料体験の申し込みを保存する（2026-11-05 から無料体験だけ。既存生徒の授業は生徒管理アプリで予約する）。
 * ブラウザ側の検証はすり抜けられるため、サーバー側でも必須項目を確認してから書き込む。
 */
export async function submitTrialApplication(
  input: TrialApplicationInput,
): Promise<SubmitResult> {
  // 隠し項目が埋まっているのは自動投稿。保存せず、正常終了として返す
  if (input.website.trim()) return { ok: true };

  const filled =
    input.subject &&
    // 検定ごとに選べる級が違う（級を聞かない検定は「級なし」）
    isValidTargetGrade(input.subject, input.targetGrade) &&
    input.name.trim() &&
    input.gradeYear &&
    emailPattern.test(input.email.trim()) &&
    isValidTel(input.tel ?? "") &&
    input.preferredDate &&
    input.preferredTime &&
    input.consent;

  if (!filled) return { ok: false, message: trialForm.errors.invalid };

  // 受付外の日時は保存しない（フォームを開いたあとに管理画面で受付を止めた場合など）
  const schedule = await loadTrialSchedule();
  if (!isBookable(schedule, input.preferredDate, input.preferredTime)) {
    return { ok: false, message: trialForm.errors.slotUnavailable };
  }

  const supabase = getSupabaseClient();

  if (!supabase) {
    console.error("[trial] Supabase が未設定のため申し込みを保存できませんでした");
    return { ok: false, message: trialForm.errors.send };
  }

  // 30分刻み枠があるとき、前後30分で重なる予約（18:00 に対する 18:30 など）をサーバー側でも弾く
  const taken = await getTakenSlots(input.preferredDate, input.preferredDate);
  if ((taken[input.preferredDate] ?? []).some((b) => slotsOverlap(b, input.preferredTime))) {
    return { ok: false, message: trialForm.errors.slotTaken };
  }

  // id はここで決める（匿名のキーでは保存した行を読み返せないため）。アプリへの知らせに使う
  const id = crypto.randomUUID();
  const row = {
    id,
    subject: input.subject,
    target_grade: input.targetGrade,
    name: input.name.trim(),
    kana: input.kana.trim() || null,
    grade_year: input.gradeYear,
    // DBの school 列が NOT NULL で、生徒管理アプリ側も school=neq.（生徒管理アプリ）で絞るため空文字で保存する
    school: input.school?.trim() || "",
    email: input.email.trim(),
    // 数字だけにそろえて保存する（管理画面の「電話する」でそのまま使える）
    tel: normalizeTel(input.tel),
    preferred_date: input.preferredDate,
    preferred_time: input.preferredTime,
    message: input.message.trim() || null,
    consent: input.consent,
    // 種別（kind）は列の既定値（trial）に任せる
  };

  // きっかけは決まった選択肢のときだけ残す
  const heardFrom = (trialForm.heardFrom.options as readonly string[]).includes(input.heardFrom ?? "")
    ? input.heardFrom
    : null;
  const referrerName = input.referrerName?.trim().slice(0, 100) || null;
  const source = {
    heard_from: heardFrom,
    first_touch: sanitizeVisitSource(input.firstTouch),
    last_touch: sanitizeVisitSource(input.lastTouch),
  };

  let { error } = await supabase
    .from("trial_applications")
    .insert({ ...row, ...source, ...(referrerName ? { referrer_name: referrerName } : {}) });

  // 列を足すSQLの実行前は、きっかけ・流入元・紹介者列を外して保存し直す（紹介者名は message に残して申し込みを止めない）
  if (error && MISSING_COLUMN.includes(error.code)) {
    console.error("[trial] 追加列が無いため、基本列だけで保存します:", error.message);
    const fallbackRow = referrerName
      ? { ...row, message: [`[紹介者: ${referrerName}]`, row.message].filter(Boolean).join("\n") }
      : row;
    ({ error } = await supabase.from("trial_applications").insert(fallbackRow));
  }

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      // 同じ日時にほぼ同時に別の人が申し込んだ場合、DB側の一意制約に阻まれてここに来る。
      // 生徒管理アプリの授業とも同じ枠を共有するので、どちらとも重ならないようになっている。
      return { ok: false, message: trialForm.errors.slotTaken };
    }
    console.error("[trial] 申し込みの保存に失敗しました:", error.message);
    return { ok: false, message: trialForm.errors.send };
  }

  // 保存は済んでいるので、メールや LINE の知らせが送れなくても申し込みは成立させる
  await Promise.all([sendTrialMails({ ...input, heardFrom: heardFrom ?? undefined }), notifyStudentApp(id)]);

  return { ok: true };
}
