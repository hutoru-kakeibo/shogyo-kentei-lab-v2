import { siteMeta } from "@/lib/content";
import { notifyTo, sendMail } from "@/lib/mailer";
import type { TrialApplicationInput } from "@/lib/trial-actions";

/**
 * 無料体験の申し込みに関するメール本文。
 * 文面を直すときはこのファイルを編集する。
 */

const weekdayNames = ["日", "月", "火", "水", "木", "金", "土"];

/** 2026-09-12 → 2026年9月12日（土） */
function formatDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  const weekday = weekdayNames[new Date(year, month - 1, day).getDay()];
  return `${year}年${month}月${day}日（${weekday}）`;
}

/** 申し込み内容の一覧（両方のメールで使う） */
function summary(input: TrialApplicationInput) {
  return [
    `受けたい検定 : ${input.subject}`,
    `受験予定の級 : ${input.targetGrade}`,
    `希望日時     : ${formatDate(input.preferredDate)} ${input.preferredTime}`,
    `お名前       : ${input.name}${input.kana ? `（${input.kana}）` : ""}`,
    `学年         : ${input.gradeYear}`,
    ...(input.school?.trim() ? [`学校名       : ${input.school.trim()}`] : []),
    `メール       : ${input.email}`,
    ...(input.tel ? [`電話番号     : ${input.tel}`] : []),
    ...(input.referrerName?.trim() ? [`お友達紹介   : ${input.referrerName.trim()}さんの紹介`] : []),
    "相談したいこと:",
    input.message ? input.message : "（未記入）",
  ].join("\n");
}

/** 申込者へ送る自動返信 */
async function sendApplicantMail(input: TrialApplicationInput) {
  const opening = `このたびは${siteMeta.name}の無料体験にお申し込みいただき、ありがとうございます。`;
  const nextStep =
    "当日は下記URLからご参加ください！\nhttps://meet.google.com/szh-wafj-rny";

  const text = `${input.name} 様

${opening}
以下の内容でお申し込みを受け付けました。

------------------------------------
${summary(input)}
------------------------------------

${nextStep}


ご不明な点があれば、このメールか下記連絡先にそのままご返信ください。

※ このメールにお心当たりがない場合は、破棄してくださいますようお願いします。

--
${siteMeta.name}（${siteMeta.tagline}）
${siteMeta.url}
電話番号：070-2427-9325
`;

  return sendMail({
    to: input.email,
    subject: `【${siteMeta.name}】無料体験のお申し込みを受け付けました`,
    text,
  });
}

/** 塾側へ送る通知 */
async function sendOwnerMail(input: TrialApplicationInput) {
  // 知ったきっかけは塾側だけに載せる（申込者への控えには不要なため）。流入元は管理画面の詳細で見る
  const heardFrom = `\n知ったきっかけ : ${input.heardFrom || "（未回答）"}`;
  const text = `無料体験の申し込みが入りました。

------------------------------------
${summary(input)}${heardFrom}
------------------------------------

申し込みの一覧・対応状況は、生徒管理アプリ（LINEのマイページ）の管理画面の「体験」で確認できます。
このメールに返信すると、申込者に直接返信できます。
`;

  return sendMail({
    to: notifyTo,
    subject: `【体験申込】${input.name}さん / ${input.subject} ${input.targetGrade} / ${formatDate(input.preferredDate)} ${input.preferredTime}`,
    text,
    // 通知メールにそのまま返信すれば申込者へ届くようにする
    replyTo: input.email,
  });
}

/**
 * 申込者への自動返信と、塾への通知をまとめて送る。
 * どちらかが失敗しても申し込み自体は成立しているため、例外は投げない。
 */
export async function sendTrialMails(input: TrialApplicationInput) {
  const [applicant, owner] = await Promise.all([
    sendApplicantMail(input),
    sendOwnerMail(input),
  ]);

  if (!applicant) console.error("[trial] 申込者への自動返信を送れませんでした:", input.email);
  if (!owner) console.error("[trial] 塾への通知メールを送れませんでした");

  return { applicant, owner };
}
