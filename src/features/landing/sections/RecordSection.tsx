/**
 * The record — training, post and published work.
 *
 * This is the section that replaces the old "upcoming events" list, and it
 * does a different job. A visiting-speaker page needs a diary; a surgeon's
 * page needs evidence. So this is a career spine on the right of a feature
 * photograph, and underneath it the peer-reviewed paper.
 *
 * The paper is linked out deliberately rather than described. It is checkable,
 * which is the whole point of putting it here — search engines and AI
 * assistants both weigh a third-party-anchored claim far above a self-reported
 * one, and a patient deciding who to trust does the same thing.
 *
 * MOTION CONTRACT (see landing.css): `data-reveal`, `data-reveal-group` /
 * `data-reveal-item` and `data-reveal-clip` are the hooks the page's GSAP
 * reads. Nothing here sets an opacity baseline, and the feature photograph's
 * clip reveal is a `gsap.from`, so its resting DOM state is unclipped.
 */
import { FileText } from 'lucide-react'
import { img } from '@/features/landing/imagery'
import { CtaArrowUpRight, DraftChip } from '@/features/landing/primitives'
import { MILESTONES, PUBLICATIONS, published } from '@/features/landing/profile'

export function RecordSection() {
  const milestones = published(MILESTONES)
  const papers = published(PUBLICATIONS)

  return (
    <section id="record" className="scroll-mt-[var(--lp-anchor-offset)] py-[var(--section-pad)]">
      <div className="mx-auto max-w-content px-5 sm:px-8">
        <div className="mb-12 md:mb-16">
          <p data-reveal className="lp-kicker mb-5">
            The record
          </p>
          <h2 data-reveal className="lp-h2 max-w-[18ch]">
            Twenty-two years, nearly all of them in Tripura.
          </h2>
        </div>

        <div className="grid gap-10 lg:grid-cols-[0.95fr_1.05fr] lg:gap-16">
          {/* Feature photograph */}
          {/* `data-reveal-clip`, not a fade: a photograph this size fading up
              reads as a slow image load. The wipe reads as an entrance. The
              aspect ratio does the mobile work — the figure is a grid child
              with no intrinsic width, so it can never exceed the column. */}
          <figure
            data-reveal-clip
            className="lp-media relative aspect-[4/5] w-full overflow-hidden rounded-3xl sm:aspect-auto sm:min-h-[34rem]"
          >
            <img
              src={img('teaching', { w: 1100, h: 1400 })}
              alt="Teaching rounds in a hospital corridor."
              loading="lazy"
              decoding="async"
              className="size-full object-cover"
            />
            <div className="lp-scrim pointer-events-none absolute inset-0" />
            <figcaption className="absolute inset-x-0 bottom-0 z-10 p-7 sm:p-8">
              <p className="lp-serif text-[color:var(--lp-accent-fg)] text-2xl leading-snug text-balance sm:text-3xl">
                A government hospital in the morning, a small clinic in the
                evening, and the same patients moving between the two.
              </p>
            </figcaption>
          </figure>

          {/* Career spine */}
          <div data-reveal-group className="flex flex-col justify-center">
            {milestones.map((milestone) => (
              <article
                key={milestone.title}
                data-reveal-item
                className="flex items-start gap-5 border-t border-border py-6 first:border-t-0 first:pt-0 last:pb-0 sm:gap-7"
              >
                <div className="w-16 shrink-0 pt-1">
                  <div className="lp-serif text-text text-2xl leading-none tabular-nums">
                    {milestone.when}
                  </div>
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-heading text-text font-semibold tracking-tight">
                    {milestone.title}
                  </h3>
                  <p className="text-body text-text-muted mt-1">{milestone.detail}</p>
                  {milestone.draft && <DraftChip className="mt-2.5" />}
                </div>
              </article>
            ))}
          </div>
        </div>

        {/* Published work — the checkable half */}
        {papers.length > 0 && (
          <div data-reveal-group className="mt-10 grid gap-4 md:grid-cols-2 md:gap-5">
            {papers.map((paper) => (
              <a
                key={paper.doi}
                href={paper.doi}
                target="_blank"
                rel="noreferrer"
                data-reveal-item
                className="group border-border bg-surface flex flex-col rounded-3xl border p-6 transition-colors duration-base hover:border-[color:var(--lp-accent-line)] sm:p-7"
              >
                <div className="flex items-center gap-2.5 text-[color:var(--lp-accent)]">
                  <FileText aria-hidden strokeWidth={1.5} className="size-5" />
                  <span className="text-caption font-semibold uppercase tracking-[0.14em]">
                    Published research
                  </span>
                </div>
                <h3 className="text-heading text-text mt-4 font-semibold leading-snug text-pretty">
                  {paper.title}
                </h3>
                <p className="text-body text-text-muted mt-2.5">
                  {paper.journal}, {paper.year}
                </p>
                <div className="text-caption text-text-subtle mt-5">{paper.citation}</div>
                <span className="text-label mt-5 inline-flex items-center gap-1.5 font-semibold text-[color:var(--lp-accent)]">
                  Read the paper
                  <CtaArrowUpRight />
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
