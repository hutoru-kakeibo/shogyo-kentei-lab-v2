import type { Metadata } from "next";
import Link from "next/link";
import { siteMeta } from "@/lib/content";
import { coursesContent } from "@/lib/courses-content";
import { BreadcrumbJsonLd } from "@/components/seo/JsonLd";
import { withDefaultOpenGraph } from "@/lib/seo";
import { CtaCard, PageHead } from "@/components/lp/LpParts";
import s from "@/components/lp/lp.module.css";

const pageTitle = "コース一覧・詳細";
const pageDescription =
  "商業検定ラボの全コース一覧・詳細です。毎週コース・キャリア設計コース・キャリア伴走コース・各種検定コース、開設中の推薦対策コースをご案内します。";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: { canonical: "/courses" },
  openGraph: withDefaultOpenGraph({
    title: `${pageTitle}｜${siteMeta.name}`,
    description: pageDescription,
    url: `${siteMeta.url}/courses`,
  }),
};

/** コース一覧・詳細ページ。トップページの「コース・対応検定」セクションから来る */
export default function CoursesPage() {
  return (
    <main>
      <BreadcrumbJsonLd
        items={[
          { name: "ホーム", path: "" },
          { name: pageTitle, path: "/courses" },
        ]}
      />

      <PageHead
        eyebrow="COURSES"
        title={pageTitle}
        lead="検定合格から進路設計まで、今の目的に合わせて選べます"
      />

      <section className={s.pageBody}>
        <div className={s.coursesTop}>
          <ul className={s.coursesPills}>
            {coursesContent.reassurancePoints.map((pt) => (
              <li key={pt} className={s.coursesPill}>
                {pt}
              </li>
            ))}
          </ul>

          <nav aria-label="コースの目次" className={s.coursesToc}>
            {coursesContent.activeCourses.map((course) => (
              <a key={course.id} href={`#${course.id}`} className={s.coursesTocItem}>
                {course.name}
              </a>
            ))}
          </nav>
        </div>

        <h2 className={s.coursesStageTitle}>{coursesContent.stage1Heading}</h2>

        <div className={s.courseDetailList}>
          {coursesContent.activeCourses.map((course) => (
            <article key={course.id} id={course.id} className={s.courseDetailCard}>
              <span className={s.courseDetailTag}>{course.tag}</span>
              <h3 className={s.courseDetailName}>{course.name}</h3>
              <p className={s.courseDetailShort}>{course.shortDesc}</p>

              <p className={s.courseDetailSub}>こんな方におすすめ</p>
              <ul className={s.courseTargetList}>
                {course.targets.map((target) => (
                  <li key={target}>{target}</li>
                ))}
              </ul>

              <p className={s.courseDetailSub}>コースの内容</p>
              <p className={s.courseDetailBody}>{course.details}</p>

              {course.subjectsLink && (
                <div className={s.courseSubjectsWrap}>
                  <Link href="/subjects" className={s.courseSubjectsLink}>
                    対応検定一覧を見る ›
                  </Link>
                </div>
              )}
            </article>
          ))}
        </div>

        <div className={s.coursesUpcomingBox}>
          <h2 className={s.coursesStageTitle}>{coursesContent.stage2Heading}</h2>
          <ul className={s.coursesUpcomingList}>
            {coursesContent.upcomingCourses.map((name) => (
              <li key={name} className={s.coursesUpcomingItem}>
                {name}
              </li>
            ))}
          </ul>
          <p className={s.coursesUpcomingNote}>{coursesContent.upcomingNote}</p>
        </div>
      </section>

      <CtaCard
        title="どのコースが合うか、まずは無料体験でご相談ください"
        body="1時間の無料体験で、今の状況に合わせた最適な進め方をご提案します。"
        label="無料体験を申し込む"
        cta="courses"
      />
    </main>
  );
}
